import assert from "node:assert/strict";

import { test, vi } from "vitest";

import { Projects } from "../../projects/projects.ts";
import { input, setup, TestProvider, until } from "./control-test-harness.ts";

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

  await assert.rejects(c.delete("alice", task.id, true), /Review/);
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

test("confirmed local cleanup skips native tree verification", async () => {
  const provider = Object.assign(new TestProvider(), {
    sessionDeletionScope: "tree" as const,
  });

  const { c, store, repo } = await setup(provider);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");
  const preview = await c.taskDeletionPreview("alice", [task.id], false);
  const native = vi.spyOn(provider, "sessionDeletionStatus");
  await c.delete("alice", task.id, false, preview.confirmation);
  assert.equal(native.mock.calls.length, 0);
  assert.equal(store.find(task.id, "alice"), undefined);
});

test("a running tree preserves every task in a mixed selection or project", async () => {
  const fixed = new TestProvider();

  const tree = Object.assign(new TestProvider(), {
    id: "tree-fixture",
    sessionDeletionScope: "tree" as const,
  });

  const { c, repo, store } = await setup(fixed);
  c.providers.set(tree.id, tree);
  c.projects = new Projects(store.database, c.workspaces);
  const { repository } = await c.projects.register(repo);
  const first = await c.start("alice", input(repository, "[input]"));

  const second = await c.start("alice", {
    ...input(repository, "[input]"),
    provider: tree.id,
  });

  const ids = [first.id, second.id];
  const waiting = () => ids.every((id) => store.get(id, "alice").pending_input);
  await until(waiting);
  const fixedDeletion = vi.spyOn(fixed, "deleteSession");
  const treeDeletion = vi.spyOn(tree, "deleteSession");

  await assert.rejects(c.delete("alice", ids, true), /running/);

  await assert.rejects(
    c.removeProject("alice", repository, true, "previous confirmation", true),
    /running/,
  );

  assert.ok(waiting());
  assert.equal(fixedDeletion.mock.calls.length, 0);
  assert.equal(treeDeletion.mock.calls.length, 0);
  assert.equal(c.projects.list().length, 1);
});
