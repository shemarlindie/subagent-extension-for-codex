import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { test, vi } from "vitest";

import { Projects } from "../../projects/projects.ts";
import {
  input,
  pendingInput,
  setup,
  TestProvider,
  until,
} from "./control-test-harness.ts";

test("an active tree keeps running and a changed tree requires fresh consent before cleanup", async () => {
  const provider = Object.assign(new TestProvider(), {
    sessionDeletionScope: "tree" as const,
  });

  const { c, store, repo } = await setup(provider);
  const task = await c.start("alice", input(repo, "[input]"));
  await until(() => !!store.get(task.id, "alice").pending_input);
  const native = vi.spyOn(provider, "deleteSession");
  const read = () => c.taskDeletionPreview("alice", [task.id], true);
  assert.equal((await read()).confirmation, undefined);
  await assert.rejects(c.delete("alice", task.id, true, "old"), /running/);
  assert.ok(store.get(task.id, "alice").pending_input);
  await c.interrupt("alice", task.id);
  const root = store.get(task.id, "alice").session_id;
  assert.ok(root);
  const children = ["first"];

  provider.sessionDeletionStatus = async () => ({
    available: true,
    tree: { root, children: [...children] },
    version: JSON.stringify(children),
  });

  const initial = await read();
  assert.ok(initial.confirmation);
  children.push("second");

  await assert.rejects(
    c.delete("alice", task.id, true, initial.confirmation),
    /changed/,
  );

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
  "a task starting after preview holds the selection and project (delete sessions: %s)",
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

    const bulk = await c.taskDeletionPreview("alice", ids, includeSession);

    const project = () =>
      c.taskDeletionPreview("alice", [], includeSession, repository);

    const idle = await project();
    assert.ok(idle.confirmation && bulk.confirmation);

    await c.send("alice", first.id, "[input]", "user");
    await until(() => !!store.get(first.id, "alice").pending_input);
    const request = pendingInput(store, first.id);
    const busy = await project();
    assert.equal(busy.confirmation, undefined);
    const reason = busy.blocked ?? "";
    assert.ok(reason.includes(first.title));
    assert.match(reason, /Stop it.*refresh/);
    const fixedDeletion = vi.spyOn(fixed, "deleteSession");
    const treeDeletion = vi.spyOn(tree, "deleteSession");

    await assert.rejects(
      c.delete("alice", ids, includeSession, bulk.confirmation),
      {
        message: reason,
      },
    );

    await assert.rejects(
      c.removeProject(
        "alice",
        repository,
        true,
        idle.confirmation,
        includeSession,
      ),
      { message: reason },
    );

    assert.ok(c.active.has(first.id));
    assert.deepEqual(pendingInput(store, first.id), request);
    assert.equal(c.projects.list().length, 1);

    for (const id of ids) {
      const task = store.get(id, "alice");
      assert.ok(task.workspace && existsSync(task.workspace));
    }

    assert.equal(fixedDeletion.mock.calls.length, 0);
    assert.equal(treeDeletion.mock.calls.length, 0);

    await c.interrupt("alice", first.id);
    const refreshed = await project();
    assert.ok(refreshed.confirmation);

    await c.removeProject(
      "alice",
      repository,
      true,
      refreshed.confirmation,
      includeSession,
    );

    assert.deepEqual(store.all(), []);
    assert.deepEqual(c.projects.list(), []);
  },
);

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
    assert.equal((await status(kept)).available, true);
    assert.equal(c.projects.list().length, 1);
    assert.equal(native.mock.calls.length, 0);

    await remove((await preview(true)).confirmation);
    assert.equal(native.mock.calls[0]?.[1], "changed");
    assert.equal(store.find(task.id, "alice"), undefined);
  },
);
