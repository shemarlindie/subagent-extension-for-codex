import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test, vi } from "vitest";

import { Projects } from "../../projects/projects.ts";
import { git } from "../../workspaces/git.ts";
import { input, setup, TestProvider, until } from "./control-test-harness.ts";

test("deleting a waiting tree checks the review before and after stopping it", async () => {
  const provider = Object.assign(new TestProvider(), {
    sessionDeletionScope: "tree" as const,
  });

  const { c, store, repo } = await setup(provider);
  const task = await c.start("alice", input(repo, "[input]"));
  await until(() => !!store.get(task.id, "alice").pending_input);
  const native = vi.spyOn(provider, "deleteSession");
  const read = () => c.taskDeletionPreview("alice", [task.id], true);
  const root = store.get(task.id, "alice").session_id;
  assert.ok(root);
  const children = ["first"];
  // The turn adds a child as it stops, once this is set.
  let addOnStop: string | undefined;

  provider.sessionDeletionStatus = async () => {
    if (addOnStop && !c.active.has(task.id)) {
      children.push(addOnStop);
      addOnStop = undefined;
    }

    return {
      available: true,
      tree: { root, children: [...children] },
      version: JSON.stringify(children),
    };
  };

  await c.send("alice", task.id, "Keep this", "user", { delivery: "queue" });
  const initial = await read();
  assert.ok(initial.confirmation);
  children.push("second");

  // A review that is stale before the stop keeps the task's work.
  await assert.rejects(
    c.delete("alice", task.id, true, initial.confirmation),
    /changed/,
  );

  assert.ok(store.get(task.id, "alice").pending_input);
  const current = await read();
  addOnStop = "third";

  await assert.rejects(
    c.delete("alice", task.id, true, current.confirmation),
    /changed/,
  );

  // A child added as the turn stopped fails the check after the stop.
  assert.deepEqual(children, ["first", "second", "third"]);
  assert.equal(c.active.has(task.id), false);
  assert.equal(store.get(task.id, "alice").pending_input, undefined);
  assert.equal(store.get(task.id, "alice").queue.length, 1);
  assert.equal(native.mock.calls.length, 0);
  const updated = await read();
  assert.deepEqual(updated.tasks[0]?.session?.tree, { root, children });
  await c.delete("alice", task.id, true, updated.confirmation);
  assert.equal(native.mock.calls[0]?.[1], JSON.stringify(children));
  assert.equal(store.find(task.id, "alice"), undefined);
});

test("local cleanup after an explicit stop keeps the recorded session", async () => {
  const provider = Object.assign(new TestProvider(), {
    sessionDeletionScope: "tree" as const,
  });

  const { c, store, repo } = await setup(provider);
  const task = await c.start("alice", input(repo, "[input]"));
  await until(() => !!store.get(task.id, "alice").pending_input);
  const recorded = store.get(task.id, "alice");
  assert.ok(recorded.session_id);
  await c.interrupt("alice", task.id);
  const preview = await c.taskDeletionPreview("alice", [task.id], false);
  assert.ok(preview.confirmation);
  const native = vi.spyOn(provider, "sessionDeletionStatus");
  await c.delete("alice", task.id, false, preview.confirmation);
  assert.equal(native.mock.calls.length, 0);
  assert.equal(store.find(task.id, "alice"), undefined);

  assert.equal(
    (await provider.sessionDeletionStatus(recorded)).available,
    true,
  );
});

test.each([false, true])(
  "project removal stops a task that started waiting after the preview (delete sessions: %s)",
  async (includeSession) => {
    const fixed = new TestProvider();

    const tree = Object.assign(new TestProvider(), {
      id: "tree-fixture",
      sessionDeletionScope: "tree" as const,
    });

    const { c, repo, store } = await setup(fixed);
    c.providers.set(tree.id, tree);
    c.projects = new Projects(store.database, c.workspaces);
    const { repository } = await c.projects.register(repo);

    const first = await c.start(
      "alice",
      input(repository, "Review release notes"),
    );

    const second = await c.start("alice", {
      ...input(repository),
      provider: tree.id,
    });

    const ids = [first.id, second.id];

    await until(() =>
      ids.every((id) => store.get(id, "alice").status === "completed"),
    );

    const idle = await c.taskDeletionPreview(
      "alice",
      [],
      includeSession,
      repository,
    );

    assert.ok(idle.confirmation);
    await c.send("alice", first.id, "[input]", "user");
    await until(() => !!store.get(first.id, "alice").pending_input);
    const workspaces = ids.map((id) => store.get(id, "alice").workspace);
    const fixedDeletion = vi.spyOn(fixed, "deleteSession");
    const treeDeletion = vi.spyOn(tree, "deleteSession");

    await c.removeProject(
      "alice",
      repository,
      true,
      idle.confirmation,
      includeSession,
    );

    assert.equal(c.active.has(first.id), false);
    assert.ok(workspaces.every((path) => path && !existsSync(path)));
    assert.equal(fixedDeletion.mock.calls.length, Number(includeSession));
    assert.equal(treeDeletion.mock.calls.length, Number(includeSession));

    assert.deepEqual(store.all(), []);
    assert.deepEqual(c.projects.list(), []);
  },
);

test("project removal requires consent for the current worktree edits", async () => {
  const { c, store, repo } = await setup();
  c.projects = new Projects(store.database, c.workspaces);
  const { repository } = await c.projects.register(repo);
  const task = await c.start("alice", input(repository));
  await until(() => store.get(task.id, "alice").status === "completed");
  const { workspace } = store.get(task.id, "alice");
  assert.ok(workspace);
  const file = join(workspace, "draft.txt");
  const review = () => c.taskDeletionPreview("alice", [], false, repository);

  const remove = (confirmation?: string, discard = true) =>
    c.removeProject("alice", repository, true, confirmation, false, discard);

  await writeFile(file, "first draft");
  const { confirmation } = await review();
  await assert.rejects(remove(confirmation, false), /Confirm discarding/);
  await writeFile(file, "revised draft");
  await assert.rejects(remove(confirmation), /Deletion details changed/);
  assert.ok(existsSync(file));

  // The outer repository cannot verify edits inside a nested checkout.
  await git(workspace, ["clone", "--quiet", repo, "nested"]);
  await writeFile(join(workspace, "nested", "changes.txt"), "Keep this");
  await assert.rejects(review, /nested repository/);
  await git(workspace, ["add", "nested"]);
  await assert.rejects(review, /submodules/);
});

test.each(["task", "project"])(
  "%s deletion refuses missing, stale or local-only consent before touching a recorded session",
  async (kind) => {
    const provider = new TestProvider();
    const { c, store, repo } = await setup(provider);
    c.projects = new Projects(store.database, c.workspaces);
    const { repository } = await c.projects.register(repo);
    const task = await c.start("alice", input(repository));
    await until(() => store.get(task.id, "alice").status === "completed");
    const status = provider.sessionDeletionStatus.bind(provider);
    let version = "reviewed";

    provider.sessionDeletionStatus = async (t) => ({
      ...(await status(t)),
      version,
    });

    const native = vi.spyOn(provider, "deleteSession");

    const preview = (includeSession: boolean) =>
      kind === "task"
        ? c.taskDeletionPreview("alice", [task.id], includeSession)
        : c.taskDeletionPreview("alice", [], includeSession, repository);

    const remove = (confirmation?: string) =>
      kind === "task"
        ? c.delete("alice", task.id, true, confirmation)
        : c.removeProject("alice", repository, true, confirmation, true);

    const localOnly = (await preview(false)).confirmation;
    const stale = (await preview(true)).confirmation;
    version = "changed";

    for (const [confirmation, error] of [
      [undefined, /Review the session files/],
      [stale, /changed/],
      [localOnly, /changed/],
    ] as const) {
      await assert.rejects(remove(confirmation), error);
    }

    const kept = store.get(task.id, "alice");
    assert.ok(kept.workspace && existsSync(kept.workspace));
    assert.equal(c.projects.list().length, 1);
    assert.equal(native.mock.calls.length, 0);

    await remove((await preview(true)).confirmation);
    assert.equal(native.mock.calls[0]?.[1], "changed");
    assert.equal(store.find(task.id, "alice"), undefined);
  },
);
