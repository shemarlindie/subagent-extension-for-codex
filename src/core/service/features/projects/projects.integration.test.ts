import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test, vi } from "vitest";

import { FixtureProvider } from "../../../../../dev/service/fixture-provider.ts";
import { until } from "../../../../../tests/support/until.ts";
import { taskDeletionPreviewSchema } from "../../../shared/tasks/deletion-contract.generated.ts";
import { callTool } from "../../platform/server/tools.ts";
import { Control } from "../tasks/runtime/control.ts";
import { Store } from "../tasks/storage/store.ts";
import { git } from "../workspaces/git.ts";
import { Workspaces } from "../workspaces/workspace.ts";
import { Projects } from "./projects.ts";

// Worker threads don't pass a stubbed HOME to the native homedir().
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();

  return {
    ...actual,
    homedir: () => process.env.HOME ?? actual.homedir(),
  };
});

async function fixture(t: import("vitest").TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "projects-test-")));
  const db = join(dir, "registry.sqlite");
  const store = new Store(db);
  const workspaces = new Workspaces(join(dir, "worktrees"), []);
  const projects = new Projects(store.database, workspaces);

  t.onTestFinished(async () => {
    if (store.database.client.isOpen) store.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function repo(name: string) {
    const path = join(dir, name);
    await mkdir(path, { recursive: true });
    execFileSync("git", ["init", "-q", path]);

    return path;
  }

  return { dir, db, store, workspaces, projects, repo };
}

async function removalFixture(t: import("vitest").TestContext) {
  const f = await fixture(t);
  const repository = await f.repo("repo");
  await f.projects.register(repository);
  const provider = new FixtureProvider();

  const control = new Control(
    f.store,
    f.workspaces,
    new Map([[provider.id, provider]]),
  );

  control.projects = f.projects;
  control.stopped = true;
  t.onTestFinished(() => control.close());

  const task = () =>
    control.start("owner", {
      provider: provider.id,
      description: "Preserved task data",
      repository,
    });

  return { ...f, control, provider, repository, task };
}

test("missing checkout cleanup keeps restored registrations, other approvals and task history", async (t) => {
  const f = await removalFixture(t);
  const old = await f.task();
  const restored = await f.repo("restored");
  await f.projects.register(restored);
  await f.projects.register(f.dir, "parent");
  await rm(f.repository, { recursive: true });
  await rm(restored, { recursive: true });

  const missing = (await f.projects.listWithGit())
    .filter((row) => row.missing)
    .map((row) => row.repository);

  assert.deepEqual(missing, [f.repository, restored]);

  await f.repo("restored");

  await callTool(
    f.control,
    "owner",
    "app_remove_missing_projects",
    { repositories: [...missing, f.dir] },
    "user",
  );

  assert.deepEqual(
    f.projects.list().map((row) => row.repository),
    [f.dir, restored],
  );

  assert.equal(f.store.get(old.id, "owner").repository, f.repository);
});

test("a missing folder batch requires the reviewed folders and keeps unverifiable Git resources", async (t) => {
  const f = await removalFixture(t);
  const second = await f.repo("second");
  await f.projects.register(second);
  const paths = [f.repository, second];
  const saved = await f.task();
  const workspace = join(f.workspaces.root, "kept");
  await mkdir(workspace, { recursive: true });

  f.store.save({
    ...f.store.get(saved.id, "owner"),
    workspace_strategy: "worktree",
    workspace,
    branch: "task/kept",
  });

  const other = await f.control.start("owner", {
    provider: f.provider.id,
    description: "Second task",
    repository: second,
  });

  for (const path of paths) await rm(path, { recursive: true });

  const preview = taskDeletionPreviewSchema.parse(
    await callTool(
      f.control,
      "owner",
      "app_preview_task_deletion",
      { missing: paths },
      "user",
    ),
  );

  assert.deepEqual(
    preview.tasks.map((task) => task.id).sort(),
    [saved.id, other.id].sort(),
  );

  assert.deepEqual(
    preview.tasks.find((task) => task.id === saved.id)?.retainedWorktree,
    { worktree: workspace, branch: "task/kept", missingCheckout: true },
  );

  const remove = () =>
    callTool(
      f.control,
      "owner",
      "app_remove_missing_projects",
      {
        repositories: paths,
        delete_tasks: true,
        confirmation: preview.confirmation,
      },
      "user",
    );

  await f.repo("second");
  await assert.rejects(remove(), /Review missing folders again/);
  assert.equal(f.store.all().length, 2);
  await rm(second, { recursive: true });
  await remove();
  assert.equal(f.projects.list().length, 0);
  assert.equal(f.store.all().length, 0);
  assert.equal(await realpath(workspace), workspace);
});

test("a pending folder trust change requires its project registration even under an approved parent", async (t) => {
  const f = await removalFixture(t);
  await f.projects.register(f.dir, "parent");

  const write = vi.fn((_decision: unknown, check: () => void) => {
    f.projects.remove(f.repository);
    check();
  });

  Object.assign(f.provider, { folderTrust: { write } });

  const change = () =>
    callTool(
      f.control,
      "owner",
      "app_write_folder_trust",
      {
        provider: f.provider.id,
        repository: f.repository,
        version: "1",
        choice: "trusted",
      },
      "user",
    );

  await assert.rejects(change(), /individually registered/);
  await assert.rejects(change(), /individually registered/);
  assert.equal(write.mock.calls.length, 1);
});

test("removing project task data deletes its tasks, history and approval", async (t) => {
  const f = await removalFixture(t);
  const first = await f.task();

  const review = async () =>
    taskDeletionPreviewSchema.parse(
      await callTool(
        f.control,
        "owner",
        "app_preview_task_deletion",
        { repository: f.repository },
        "user",
      ),
    );

  const earlier = await review();
  const second = await f.task();
  const discarded: string[] = [];

  vi.spyOn(f.workspaces, "discard").mockImplementation(async (task) => {
    discarded.push(task.id);
  });

  await assert.rejects(
    f.control.removeProject("owner", f.repository, true, earlier.confirmation),
    /Deletion details changed/,
  );

  assert.deepEqual(discarded, []);

  assert.deepEqual(
    f.store
      .all()
      .map((task) => task.id)
      .sort(),
    [first.id, second.id].sort(),
  );

  assert.equal(await f.projects.resolve(f.repository), f.repository);
  const current = await review();

  await callTool(
    f.control,
    "owner",
    "app_remove_project",
    {
      repository: f.repository,
      delete_tasks: true,
      confirmation: current.confirmation,
    },
    "user",
  );

  assert.deepEqual(discarded.sort(), [first.id, second.id].sort());
  assert.deepEqual(f.store.all(), []);
  assert.deepEqual(f.projects.list(), []);
  assert.throws(() => f.store.events(first.id, "owner"), /Task not found/);
});

test("project removal deletes reviewed agent sessions with task data", async (t) => {
  const f = await removalFixture(t);
  const task = await f.task();
  const saved = f.store.get(task.id, "owner");
  saved.session_id = "session";
  saved.session_owner = f.control.ownerWorker;
  f.store.save(saved);
  const { provider } = f;
  const deleted: string[] = [];

  provider.sessionDeletionStatus = async () => ({
    available: true,
    resources: [],
    version: "verified",
  });

  provider.deleteSession = async (session) => {
    deleted.push(session.id);
  };

  const preview = taskDeletionPreviewSchema.parse(
    await callTool(
      f.control,
      "owner",
      "app_preview_task_deletion",
      { repository: f.repository, delete_agent_task: true },
      "user",
    ),
  );

  await callTool(
    f.control,
    "owner",
    "app_remove_project",
    {
      repository: f.repository,
      delete_tasks: true,
      delete_agent_task: true,
      confirmation: preview.confirmation,
    },
    "user",
  );

  assert.deepEqual(deleted, [task.id]);
  assert.deepEqual(f.store.all(), []);
  assert.deepEqual(f.projects.list(), []);
});

test("failed project cleanup keeps approval and remaining tasks and reports partial deletion", async (t) => {
  const f = await removalFixture(t);
  const kept = await f.task();
  await f.task();

  vi.spyOn(f.workspaces, "discard").mockImplementation(async (task) => {
    if (task.id === kept.id) throw new Error("Worktree cleanup failed");
  });

  await assert.rejects(
    f.control.removeProject("owner", f.repository, true),
    /Saved approvals were not removed.*Some task data may already be removed.*Worktree cleanup failed/,
  );

  assert.equal(f.store.get(kept.id, "owner").id, kept.id);
  assert.equal(await f.projects.resolve(f.repository), f.repository);
  f.control.rename("owner", kept.id, "Retry cleanup");
  vi.mocked(f.workspaces.discard).mockResolvedValue(undefined);
  await f.control.removeProject("owner", f.repository, true);
  assert.deepEqual(f.store.all(), []);
  assert.deepEqual(f.projects.list(), []);
});

test("project removal locks new tasks and every batch member during cleanup", async (t) => {
  const f = await removalFixture(t);
  const first = await f.task();
  const second = await f.task();
  let release!: () => void;
  let entered!: () => void;

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });

  vi.spyOn(f.workspaces, "discard")
    .mockImplementationOnce(async () => {
      entered();
      await gate;
    })
    .mockResolvedValue(undefined);

  const removal = f.control.removeProject("owner", f.repository, true);
  await started;

  try {
    await assert.rejects(f.task(), /being (?:removed|deleted)/);

    for (const task of [first, second]) {
      assert.throws(
        () => f.control.rename("owner", task.id, "Changed"),
        /being (?:removed|deleted)/,
      );

      await assert.rejects(
        f.control.send("owner", task.id, "Continue", "user"),
        /being (?:removed|deleted)/,
      );

      await assert.rejects(
        f.control.delete("owner", task.id),
        /being (?:removed|deleted)/,
      );
    }

    await assert.rejects(
      f.control.removeProject("owner", f.repository),
      /being (?:removed|deleted)/,
    );

    assert.equal(f.store.all().length, 2);
  } finally {
    release();
    await removal;
  }

  assert.deepEqual(f.store.all(), []);
  assert.deepEqual(f.projects.list(), []);
});

test("project registration requires user authority and grants live persistent access only after submission", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("new-project");
  const control = new Control(f.store, f.workspaces, new Map());
  control.projects = f.projects;
  const tool = "app_register_project";

  await assert.rejects(
    callTool(control, "owner", tool, { repository }),
    /user interface/i,
  );

  await assert.rejects(
    callTool(control, "owner", "app_browse_project", {}),
    /user interface/i,
  );

  await assert.rejects(f.projects.resolve(repository), /outside allowed roots/);
  assert.deepEqual(f.projects.list(), []);

  await assert.rejects(
    callTool(control, "owner", tool, { repository: "relative/path" }, "user"),
    /absolute/i,
  );

  await mkdir(join(repository, "src"));

  await assert.rejects(
    callTool(
      control,
      "owner",
      tool,
      { repository: join(repository, "src") },
      "user",
    ),
    new RegExp(`inside the Git repository .*Add ${repository} instead`),
  );

  assert.deepEqual(f.projects.list(), []);

  assert.deepEqual(
    await callTool(control, "owner", tool, { repository }, "user"),
    { repository, kind: "repository" },
  );

  assert.equal(await f.projects.resolve(repository), repository);
  await callTool(control, "owner", tool, { repository }, "user");
  assert.equal(f.projects.list().length, 1);
  const reopened = new Store(f.db);

  try {
    const registry = new Projects(
      reopened.database,
      new Workspaces(join(f.dir, "reopened-worktrees"), []),
    );

    assert.equal(await registry.resolve(repository), repository);
  } finally {
    reopened.close();
  }
});

test("registration persists and a running registry sees CLI database updates", async (t) => {
  const f = await fixture(t);

  const a = await f.repo("a");
  const b = await f.repo("b");

  await f.projects.register(a);
  assert.equal(await f.projects.resolve(a), a);
  await assert.rejects(f.projects.resolve(b), /outside allowed roots/);
  const cliStore = new Store(f.db);

  try {
    const cli = new Projects(
      cliStore.database,
      new Workspaces(join(f.dir, "unused"), []),
    );

    await cli.register(b);
  } finally {
    cliStore.close();
  }

  assert.equal(await f.projects.resolve(b), b);

  assert.deepEqual(
    f.projects.list().map((p) => p.repository),
    [a, b],
  );
});

test("approved parent roots permit child repositories but block siblings and symlink escapes", async (t) => {
  const f = await fixture(t);
  const parent = join(f.dir, "approved");
  const inside = await f.repo("approved/inside");
  const outside = await f.repo("approved-sibling/outside");
  await f.projects.register(parent, "parent");
  assert.equal(await f.projects.resolve(inside), inside);
  await assert.rejects(f.projects.resolve(outside), /outside allowed roots/);
  const escape = join(parent, "escape");
  await symlink(outside, escape, "dir");
  await assert.rejects(f.projects.resolve(escape), /outside allowed roots/);
  const alias = join(f.dir, "alias");
  await symlink(inside, alias, "dir");
  assert.equal(await f.projects.resolve(alias), inside);
  await assert.rejects(f.projects.resolve(parent), /git|repository root/i);
});

test("registered repository aliases are canonicalized before persistence", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("repo");
  const alias = join(f.dir, "alias");
  await symlink(repository, alias, "dir");
  await f.projects.register(alias);
  await f.projects.register(repository);

  assert.deepEqual(
    f.projects.list().map((project) => project.repository),
    [repository],
  );
});

test("project names are trimmed, persisted, and retained by repeated registration", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("repo");
  await f.projects.register(repository);
  f.projects.rename(repository, "  My project  ");
  await f.projects.register(repository);

  assert.deepEqual(
    f.projects.list().map((project) => project.name),
    ["My project"],
  );

  const reopened = new Store(f.db);

  try {
    const registry = new Projects(
      reopened.database,
      new Workspaces(join(f.dir, "reopened-worktrees"), []),
    );

    assert.deepEqual(
      registry.list().map((project) => project.name),
      ["My project"],
    );

    registry.rename(repository, "x".repeat(200));

    assert.deepEqual(
      f.projects.list().map((project) => project.name),
      ["x".repeat(200)],
    );
  } finally {
    reopened.close();
  }
});

test("project rename rejects invalid names and unregistered roots without changing approval", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("repo");
  const missing = await f.repo("missing");
  await f.projects.register(repository);

  for (const name of ["", " \n\t ", "x".repeat(201)]) {
    await assert.rejects(async () => f.projects.rename(repository, name));
  }

  await assert.rejects(async () => f.projects.rename(missing, "Missing"));

  assert.deepEqual(
    f.projects.list().map((project) => project.name),
    ["repo"],
  );

  assert.equal(await f.projects.resolve(repository), repository);
});

test("project removal is idempotent even after its directory disappears", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("gone/repo");
  const retained = await f.repo("retained");
  await f.projects.register(repository);
  await f.projects.register(retained);
  await rm(join(f.dir, "gone"), { recursive: true });
  await writeFile(join(f.dir, "gone"), "no longer a directory");
  f.projects.remove(repository);
  f.projects.remove(repository);

  assert.deepEqual(
    f.projects.list().map((project) => project.repository),
    [retained],
  );

  assert.equal(await f.projects.resolve(retained), retained);
  assert.deepEqual(f.workspaces.allowedRoots, [retained]);
});

test("saved-root removal resolves aliases only when exact matching is disabled", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("linked/repo");
  await f.projects.register(repository);
  const alias = join(f.dir, "alias");
  await symlink(repository, alias);
  f.projects.remove(alias, true);

  assert.deepEqual(
    f.projects.list().map((project) => project.repository),
    [repository],
  );

  assert.equal(await f.projects.resolve(repository), repository);
  f.projects.remove(alias);

  assert.deepEqual(f.projects.list(), []);
  await assert.rejects(f.projects.resolve(repository), /outside allowed roots/);
});

test("removing a listed child preserves its explicit parent grant", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("parent/repo");
  const parent = join(f.dir, "parent");
  await f.projects.register(parent, "parent");
  await f.projects.register(repository);
  f.projects.remove(repository);

  assert.deepEqual(f.projects.list(), [
    { repository: parent, name: "parent", kind: "parent" },
  ]);

  assert.equal(await f.projects.resolve(repository), repository);
});

test("removing approval preserves task history and files but blocks new tasks and continuation", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("repo");

  execFileSync("git", [
    "-C",
    repository,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "initial",
  ]);

  const file = join(repository, "keep.txt");
  await writeFile(file, "User file");
  await f.projects.register(repository);
  const provider = new FixtureProvider();

  const control = new Control(
    f.store,
    f.workspaces,
    new Map([[provider.id, provider]]),
  );

  control.projects = f.projects;

  try {
    const task = await control.start("owner", {
      provider: "fixture",
      description: "Review [input]",
      repository,
    });

    await until(() => !!f.store.get(task.id, "owner").pending_input);
    const waiting = f.store.get(task.id, "owner");
    await control.removeProject("owner", repository);
    assert.ok(control.active.has(task.id));
    assert.deepEqual(f.store.get(task.id, "owner"), waiting);
    assert.equal(await realpath(file), file);

    await control.interrupt("owner", task.id);
    const stopped = f.store.get(task.id, "owner");

    await assert.rejects(
      control.start("owner", {
        provider: "fixture",
        description: "Another task",
        repository,
      }),
      /outside allowed roots/,
    );

    await assert.rejects(
      control.send("owner", task.id, "Continue", "user"),
      /outside allowed roots/,
    );

    assert.equal(f.store.all().length, 1);
    assert.deepEqual(f.store.get(task.id, "owner"), stopped);
  } finally {
    await control.close();
  }
});

for (const missing of ["deleted", "parent replaced with file"] as const) {
  test(`an approved root with a ${missing} path does not block other projects`, async (t) => {
    const f = await fixture(t);
    const unavailable = await f.repo("unavailable/repo");
    const available = await f.repo("available");
    const outside = await f.repo("outside");
    await f.projects.register(unavailable);
    await f.projects.register(available);
    await rm(join(f.dir, "unavailable"), { recursive: true });

    if (missing === "parent replaced with file") {
      await writeFile(join(f.dir, "unavailable"), "no longer a directory");
    }

    assert.equal(await f.projects.resolve(available), available);

    assert.deepEqual(
      f.projects.list().map((p) => p.repository),
      [available, unavailable],
      "temporary filesystem failures must not revoke saved approval",
    );

    await assert.rejects(f.projects.resolve(unavailable), {
      code: missing === "deleted" ? "ENOENT" : "ENOTDIR",
    });

    await assert.rejects(f.projects.resolve(outside), /outside allowed roots/);

    if (missing === "parent replaced with file") {
      await rm(join(f.dir, "unavailable"));
    }

    await f.repo("unavailable/repo");
    assert.equal(await f.projects.resolve(unavailable), unavailable);
  });
}

test("unexpected approved-root filesystem errors still fail closed", async (t) => {
  const f = await fixture(t);
  const broken = await f.repo("broken");
  const available = await f.repo("available");
  await f.projects.register(broken);
  await f.projects.register(available);
  await rm(broken, { recursive: true });
  await symlink(broken, broken, "dir");
  await assert.rejects(f.projects.resolve(available), { code: "ELOOP" });
});

test("repository approval does not grant access to independent nested repositories", async (t) => {
  const f = await fixture(t);
  const outer = await f.repo("outer");
  const nested = await f.repo("outer/nested");
  await f.projects.register(outer);
  assert.equal(await f.projects.resolve(outer), outer);

  await assert.rejects(
    f.projects.resolve(nested),
    /outside allowed roots|not registered/i,
  );

  await f.projects.register(nested);
  assert.equal(await f.projects.resolve(nested), nested);

  const another = await f.repo("outer/another");

  await assert.rejects(
    f.projects.resolve(another),
    /outside allowed roots|not registered/i,
  );

  await f.projects.register(outer, "parent");
  assert.equal(await f.projects.resolve(another), another);
});

test("tasks and interrupted continuations stay bound to the chosen project", async (t) => {
  const f = await fixture(t);

  const a = await f.repo("a");
  const b = await f.repo("b");

  for (const repo of [a, b]) {
    execFileSync("git", [
      "-C",
      repo,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "initial",
    ]);

    await f.projects.register(repo);
  }

  const provider = new FixtureProvider();

  const control = new Control(
    f.store,
    f.workspaces,
    new Map([[provider.id, provider]]),
  );

  control.projects = f.projects;

  try {
    await assert.rejects(
      control.start("owner", {
        provider: "fixture",
        title: "relative",
        description: "relative",
        repository: "relative/project",
      }),
      /absolute repository path/,
    );

    assert.equal(f.store.all().length, 0);

    const task = await control.start("owner", {
      provider: "fixture",
      title: "Review [input]",
      description: "Review [input]",
      repository: b,
    });

    await until(() => f.store.get(task.id, "owner").status === "waiting");
    const started = f.store.get(task.id, "owner");
    assert.equal(started.repository, b);
    assert.equal(started.workspace, b);

    assert.equal(
      (
        await git(started.workspace, [
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ])
      ).trim(),
      join(b, ".git"),
    );

    await control.interrupt("owner", task.id);

    const { task: resumed } = await control.send(
      "owner",
      task.id,
      "Continue [input]",
      "user",
    );

    assert.equal(resumed.repository, b);
    assert.equal(resumed.workspace, started.workspace);
    await until(() => f.store.get(task.id, "owner").status === "waiting");
    assert.equal(f.store.get(task.id, "owner").repository, b);
  } finally {
    await control.close();
  }
});

test("registering, renaming and removing a project each report a change", async (t) => {
  const { store, workspaces, repo } = await fixture(t);
  let changes = 0;
  const projects = new Projects(store.database, workspaces, () => changes++);
  const repository = await repo("changes");

  await projects.register(repository);
  projects.rename(repository, "Renamed");
  projects.remove(repository);
  assert.equal(changes, 3);

  // Nothing changes when a rename fails or the list is only read.
  assert.throws(() => projects.rename(repository, "Gone"), /no longer/);
  projects.list();
  assert.equal(changes, 3);
});

test("a plain folder registers at its exact root and lists without Git", async (t) => {
  const f = await fixture(t);
  const folder = join(f.dir, "notes");
  await mkdir(join(folder, "sub"), { recursive: true });

  assert.deepEqual(await f.projects.register(folder), {
    repository: folder,
    kind: "repository",
  });

  assert.equal((await f.projects.listWithGit())[0]?.git, "none");
  assert.equal(await f.projects.resolve(folder), folder);

  await assert.rejects(
    f.projects.resolve(join(folder, "sub")),
    /outside allowed roots/,
  );
});

test("a project's Git state is reused briefly, then read again", async (t) => {
  const f = await fixture(t);
  const folder = join(f.dir, "notes");
  await mkdir(folder);
  await f.projects.register(folder);
  assert.equal((await f.projects.listWithGit())[0]?.git, "none");

  execFileSync("git", ["init", "-q", folder]);
  assert.equal((await f.projects.listWithGit())[0]?.git, "none");

  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start + 11_000);
  t.onTestFinished(() => clock.mockRestore());
  assert.equal((await f.projects.listWithGit())[0]?.git, "no_commits");

  await rm(folder, { recursive: true });
  clock.mockReturnValue(start + 22_000);
  assert.equal((await f.projects.listWithGit())[0]?.git, undefined);
});

test("registration rejects folders that are too broad or hold service data", async (t) => {
  const f = await fixture(t);
  const home = join(f.dir, "home");
  const data = join(f.dir, "data");
  await mkdir(join(home, "projects"), { recursive: true });
  await mkdir(join(data, "inner"), { recursive: true });

  vi.stubEnv("HOME", home);
  vi.stubEnv("SUBAGENT_PLATFORM_DATA", data);

  t.onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  await assert.rejects(f.projects.register(home), /too broad/);
  await assert.rejects(f.projects.register(f.dir), /too broad/);
  await assert.rejects(f.projects.register("/"), /too broad/);
  await assert.rejects(f.projects.register(data), /extension's own data/);

  await assert.rejects(
    f.projects.register(join(data, "inner")),
    /extension's own data/,
  );

  await f.projects.register(join(home, "projects"));

  // A name that only starts with dots is still inside its parent.
  const dotted = join(f.dir, "dotted");
  await mkdir(join(dotted, "..data"), { recursive: true });
  vi.stubEnv("SUBAGENT_PLATFORM_DATA", join(dotted, "..data"));
  await assert.rejects(f.projects.register(dotted), /extension's own data/);
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
  "a folder the service can't read is not added, starts no task and takes no new turn",
  async (t) => {
    const f = await fixture(t);
    const provider = new FixtureProvider({ turnDelayMs: 0, replyPaceMs: 0 });

    const control = new Control(
      f.store,
      f.workspaces,
      new Map([[provider.id, provider]]),
    );

    control.projects = f.projects;
    t.onTestFinished(() => control.close());

    const blocked = join(f.dir, "blocked");
    const allowed = join(f.dir, "allowed");
    await mkdir(blocked);
    await mkdir(allowed);
    await chmod(blocked, 0o000);
    t.onTestFinished(() => chmod(blocked, 0o755));

    await assert.rejects(
      f.projects.register(blocked),
      /Can't access .*blocked\. On macOS, allow access in System Settings/,
    );

    assert.deepEqual(f.projects.list(), []);
    await f.projects.register(allowed);

    const task = await control.start("owner", {
      provider: provider.id,
      description: "Plain folder task",
      repository: allowed,
    });

    await vi.waitFor(() =>
      assert.equal(f.store.get(task.id, "owner").status, "completed"),
    );

    await chmod(allowed, 0o000);
    t.onTestFinished(() => chmod(allowed, 0o755));

    await assert.rejects(
      control.start("owner", {
        provider: provider.id,
        description: "Blocked at start",
        repository: allowed,
      }),
      /Can't access .*allowed/,
    );

    await assert.rejects(
      control.send("owner", task.id, "Continue", "user"),
      /Can't access .*allowed/,
    );
  },
);

test("known Git state joins the projects as they are now", async (t) => {
  const f = await fixture(t);

  const kept = await f.repo("kept");
  const removed = await f.repo("removed");
  const reregistered = await f.repo("reregistered");

  for (const repository of [kept, removed, reregistered]) {
    await f.projects.register(repository);
  }

  const known = await f.projects.listWithGit();
  assert.ok(known.every((project) => project.git));

  // Changes that land while a view waits on Git.
  f.projects.rename(kept, "Renamed");
  f.projects.remove(removed);
  await f.projects.register(reregistered, "parent");
  const added = await f.repo("added");
  await f.projects.register(added);

  assert.deepEqual(
    f.projects.withKnownGit(known).map(({ repository, name, kind, git }) => ({
      repository,
      name,
      kind,
      git: !!git,
    })),
    [
      { repository: added, name: "added", kind: "repository", git: false },
      { repository: kept, name: "Renamed", kind: "repository", git: true },
      {
        repository: reregistered,
        name: "reregistered",
        kind: "parent",
        git: false,
      },
    ],
  );
});
