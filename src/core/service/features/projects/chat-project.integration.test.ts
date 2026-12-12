import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { test, type TestContext } from "vitest";

import { copyCommittedRepository } from "../../../../../tests/support/repository-test-harness.ts";
import {
  hostProjectCandidate,
  withHostRepository,
} from "../../platform/panel/host-context.ts";
import { Control } from "../tasks/runtime/control.ts";
import { Store } from "../tasks/storage/store.ts";
import { Workspaces } from "../workspaces/workspace.ts";
import { autoRegisterChatProject, currentChatProject } from "./chat-project.ts";
import { Projects } from "./projects.ts";

async function fixture(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "chat-project-")));
  const store = new Store(join(dir, "db.sqlite"));
  const workspaces = new Workspaces(join(dir, "worktrees"), []);
  const control = new Control(store, workspaces, new Map());
  const projects = new Projects(store.database, workspaces);
  control.projects = projects;

  t.onTestFinished(async () => {
    await control.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function repo(name: string) {
    const repository = join(dir, name);
    await mkdir(repository, { recursive: true });
    execFileSync("git", ["init", "-q", repository]);

    return repository;
  }

  const enable = (owner = "alice", value = true) =>
    control.settings.update(
      owner,
      { set: { projects: { auto_register_chat: value } } },
      "user",
    );

  return { dir, control, projects, repo, enable };
}

const hostDirectory = (directory: string) => pathToFileURL(directory).href;

test("chat project registration is enabled by default and opt-out is owner scoped", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("project");

  assert.equal(
    f.control.settings.values("alice").projects.auto_register_chat,
    true,
  );

  f.enable("alice", false);

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
    ),
    undefined,
  );

  assert.deepEqual(f.projects.list(), []);

  await assert.rejects(f.projects.resolve(repository), /outside allowed roots/);

  assert.match(
    String(
      (await currentChatProject(f.control, "alice", hostDirectory(repository)))
        .next_step,
    ),
    /^Ask the user/,
  );

  assert.equal(
    await autoRegisterChatProject(f.control, "bob", hostDirectory(repository)),
    repository,
  );

  assert.deepEqual(
    await currentChatProject(f.control, "alice", hostDirectory(repository)),
    {
      repository,
      git: "no_commits",
      registered: true,
      auto_register_on_task_start: false,
    },
  );
});

test("task-start registration requires the task to target the thread root", async (t) => {
  const f = await fixture(t);

  const repository = await f.repo("project");
  const other = await f.repo("other");

  await mkdir(join(repository, "src"));

  for (const target of [other, "relative/project"]) {
    assert.equal(
      await autoRegisterChatProject(
        f.control,
        "alice",
        hostDirectory(repository),
        target,
      ),
      undefined,
    );
  }

  assert.deepEqual(f.projects.list(), []);

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
      join(repository, "src"),
    ),
    repository,
  );

  assert.equal(await f.projects.resolve(repository), repository);
});

test("registration failures never block the task start", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("project");

  f.projects.register = async () => {
    throw new Error("database is locked");
  };

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
    ),
    undefined,
  );
});

test("opted-in trusted host directories register the canonical Git root and grant live access", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("project");
  await mkdir(join(repository, "src"));
  const alias = join(f.dir, "alias");
  await symlink(repository, alias, "dir");

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(join(alias, "src")),
    ),
    repository,
  );

  assert.equal(await f.projects.resolve(repository), repository);

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
    ),
    repository,
  );

  assert.deepEqual(
    f.projects.list().map(({ repository, kind }) => ({ repository, kind })),
    [{ repository, kind: "repository" }],
  );
});

test("invalid or absent host directories never grant access despite opt-in", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("project");
  const plainDirectory = join(f.dir, "plain-directory");
  await mkdir(plainDirectory);

  for (const directory of [
    undefined,
    "relative/path",
    repository,
    "https://example.com/project",
    "file://remote-host/project",
    "file:///nonexistent-chat-project",
    pathToFileURL(plainDirectory).href,
    "x".repeat(4097),
  ]) {
    assert.equal(
      await autoRegisterChatProject(f.control, "alice", directory),
      undefined,
    );
  }

  assert.deepEqual(f.projects.list(), []);

  await assert.rejects(f.projects.resolve(repository), /outside allowed roots/);
});

test("disabling automatic registration preserves prior approval and stops approving new chats", async (t) => {
  const f = await fixture(t);

  const prior = await f.repo("prior");
  const next = await f.repo("next");

  assert.equal(
    await autoRegisterChatProject(f.control, "alice", hostDirectory(prior)),
    prior,
  );

  f.enable("alice", false);

  assert.equal(
    await autoRegisterChatProject(f.control, "alice", hostDirectory(next)),
    undefined,
  );

  assert.equal(await f.projects.resolve(prior), prior);

  await assert.rejects(f.projects.resolve(next), /outside allowed roots/);

  assert.deepEqual(
    f.projects.list().map((project) => project.repository),
    [prior],
  );
});

async function mainCheckout(t: TestContext) {
  const f = await fixture(t);
  const main = join(f.dir, "main");
  const linked = join(f.dir, "linked");
  await copyCommittedRepository(main);

  const add = (path: string) =>
    execFileSync("git", [
      "-C",
      main,
      "worktree",
      "add",
      "-q",
      "--detach",
      path,
    ]);

  return { ...f, main, linked, add };
}

test("linked chat worktrees inherit only a live main approval", async (t) => {
  const { projects, control, main, linked, add, dir } = await mainCheckout(t);
  await projects.register(main, "parent");
  add(linked);
  await assert.rejects(projects.resolve(linked), /outside allowed roots/);

  await projects.register(main);
  const managed = join(dir, "worktrees", "task");
  add(managed);

  assert.equal(
    await autoRegisterChatProject(control, "alice", hostDirectory(linked)),
    linked,
  );

  assert.deepEqual(
    projects.list().map((row) => row.repository),
    [main],
  );

  const known = await projects.listWithGit();

  assert.deepEqual(
    known.filter((row) => row.inherited).map((row) => row.repository),
    [linked],
  );

  await assert.rejects(projects.resolve(managed), /outside allowed roots/);

  const access = await projects.access(linked);
  projects.remove(main);
  assert.throws(access.check, /outside allowed roots/);
  assert.deepEqual(projects.withKnownGit(known), []);
  await assert.rejects(projects.resolve(linked), /outside allowed roots/);

  await projects.register(main);
  await projects.register(linked);
  assert.equal((await projects.listWithGit()).length, 2);
  projects.remove(main);
  assert.equal(await projects.resolve(linked), linked);
  await assert.rejects(projects.resolve(main), /outside allowed roots/);
});

test("replaced or moved worktrees cannot inherit through stale Git entries", async (t) => {
  const { projects, main, linked, add, dir, repo } = await mainCheckout(t);
  add(linked);
  await projects.register(main);
  assert.equal(await projects.resolve(linked), linked);
  const sibling = join(dir, "sibling");
  add(sibling);
  await copyFile(join(sibling, ".git"), join(linked, ".git"));
  await assert.rejects(projects.resolve(linked), /outside allowed roots/);
  const moved = join(dir, "moved");
  await rename(sibling, moved);
  await repo("sibling");
  await assert.rejects(projects.resolve(sibling), /outside allowed roots/);
  await assert.rejects(projects.resolve(moved), /outside allowed roots/);
});

test("automatic registration preserves existing parent grants", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("parent-project");
  await f.projects.register(repository, "parent");
  const nested = await f.repo("parent-project/nested");

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
    ),
    repository,
  );

  assert.equal(
    f.projects.list().find((project) => project.repository === repository)
      ?.kind,
    "parent",
  );

  assert.equal(
    await autoRegisterChatProject(f.control, "alice", hostDirectory(nested)),
    nested,
  );

  assert.equal(
    f.projects.list().find((project) => project.repository === repository)
      ?.kind,
    "parent",
  );

  assert.equal(await f.projects.resolve(nested), nested);

  assert.deepEqual(
    f.projects.list().map((project) => project.repository),
    [repository],
  );
});

test("missing project registry makes automatic chat registration a graceful no-op", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("project");
  f.control.projects = undefined;

  assert.equal(
    await autoRegisterChatProject(
      f.control,
      "alice",
      hostDirectory(repository),
    ),
    undefined,
  );
});

async function plainFolder(dir: string, name: string) {
  const folder = join(dir, name);
  await mkdir(folder, { recursive: true });

  return folder;
}

test("an unregistered plain chat folder is reported, offered and never added", async (t) => {
  const f = await fixture(t);
  const folder = await plainFolder(f.dir, "notes");

  const current = await currentChatProject(
    f.control,
    "alice",
    hostDirectory(folder),
  );

  assert.equal(current.repository, folder);
  assert.equal(current.git, "none");
  assert.equal(current.registered, false);
  assert.equal(current.auto_register_on_task_start, false);
  assert.match(current.next_step ?? "", /Allow tasks here/);

  assert.equal(
    await autoRegisterChatProject(f.control, "alice", hostDirectory(folder)),
    undefined,
  );

  assert.deepEqual(f.projects.list(), []);
});

test("a chat in a registered plain folder's subfolder resolves to that folder", async (t) => {
  const f = await fixture(t);
  const folder = await plainFolder(f.dir, "notes");
  const child = await plainFolder(folder, "deep/inside");
  await f.projects.register(folder);

  const current = await currentChatProject(
    f.control,
    "alice",
    hostDirectory(child),
  );

  assert.equal(current.repository, folder);
  assert.equal(current.registered, true);

  assert.deepEqual(
    await withHostRepository(f.control, {
      host_directory: hostDirectory(child),
    }),
    { host_directory: hostDirectory(child), repository: folder },
  );
});

test("a directory registration would reject is no candidate", async (t) => {
  const f = await fixture(t);

  assert.equal(
    await hostProjectCandidate(f.control, pathToFileURL("/").href),
    undefined,
  );
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
  "a folder the service can't read stays a candidate with unknown Git",
  async (t) => {
    const f = await fixture(t);
    const folder = await plainFolder(f.dir, "blocked");
    await chmod(folder, 0o000);
    t.onTestFinished(() => chmod(folder, 0o755));

    assert.deepEqual(
      await hostProjectCandidate(f.control, pathToFileURL(folder).href),
      { repository: folder },
    );

    assert.equal(
      await autoRegisterChatProject(f.control, "alice", hostDirectory(folder)),
      undefined,
    );
  },
);
