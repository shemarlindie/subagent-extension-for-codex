import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

import { test, type TestContext } from "vitest";

import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { ArchiveStore } from "../storage/archive-store.ts";
import { Store } from "../storage/store.ts";
import { Drafts } from "./drafts.ts";
import { UpdateWaits, waitForUpdates, type UpdateRequest } from "./updates.ts";

/** Holds update waits that last until a change or a replacement ends them. */
function replacementHarness(t: TestContext) {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());
  const drafts = new Drafts(store.bus);
  const waits = new UpdateWaits();

  return {
    store,
    drafts,
    wait: (owner: string, ids: Partial<UpdateRequest>) =>
      waitForUpdates(store, drafts, waits, owner, {
        after: store.revision(owner),
        wait_ms: 20000,
        ...ids,
      }),
  };
}

/** Whether `wait` still holds after a moment. */
async function holds(wait: Promise<unknown>) {
  return (await Promise.race([wait, sleep(50, "held")])) === "held";
}

test("a replacing wait ends the wait it replaces and then holds", async (t) => {
  const { store, wait } = replacementHarness(t);
  const replaced = wait("alice", { wait_id: "a" });
  const replacing = wait("alice", { wait_id: "b", replaces: "a" });

  assert.deepEqual(await replaced, { revision: store.revision("alice") });
  assert.equal(await holds(replacing), true);
  store.markChanged("alice");
  await replacing;
});

test("a replacement that arrives first ends the replaced wait on arrival", async (t) => {
  const { store, wait } = replacementHarness(t);
  const replacing = wait("alice", { wait_id: "b", replaces: "a" });
  const replaced = wait("alice", { wait_id: "a" });

  assert.equal(await holds(replaced), false);
  store.markChanged("alice");
  await replacing;
});

test("a replacement leaves another owner's wait with the same id held", async (t) => {
  const { store, wait } = replacementHarness(t);
  const bobs = wait("bob", { wait_id: "a" });
  const alices = wait("alice", { replaces: "a" });

  assert.equal(await holds(bobs), true);
  store.markChanged("bob");
  store.markChanged("alice");
  await Promise.all([bobs, alices]);
});

function completedTask(store: Store) {
  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Move them",
    }),
    id: "task",
    conversation_id: "chat",
    title: "Move them",
    owner: "alice",
    created_by: "user",
    status: "completed",
    created_at: "",
    updated_at: "",
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
  };

  store.save(task);

  return task;
}

test("draft-only changes and wait replacement both release an update wait", async (t) => {
  const { store, drafts, wait } = replacementHarness(t);
  const task = completedTask(store);
  const draft = { task_id: task.id, message_id: "m", after_length: 2 };
  drafts.append("alice", task.id, "m", "Hi");

  const growing = wait("alice", { draft });
  assert.ok(await holds(growing));
  drafts.append("alice", task.id, "m", "!");
  const grown = await growing;
  assert.ok("draft" in grown && grown.draft?.text === "Hi!");

  const current = { ...draft, after_length: 3 };
  const clearing = wait("alice", { draft: current });
  assert.ok(await holds(clearing));
  drafts.clear(task.id);
  const cleared = await clearing;
  assert.ok("draft" in cleared && cleared.draft === null);

  // An early replacement must also release a draft wait that otherwise has nothing to read.
  await wait("alice", { replaces: "old", wait_ms: 0 });

  assert.equal(
    await holds(
      wait("alice", {
        wait_id: "old",
        draft: { task_id: task.id, after_length: 0 },
      }),
    ),
    false,
  );

  assert.equal(store.bus.listenerCount("draft"), 0);
});

test("previews span projects but exclude archived tasks and other chats", async (t) => {
  const { store, wait } = replacementHarness(t);
  const task = completedTask(store);
  store.save({ ...task, id: "second", project: "/second" });
  store.save({ ...task, id: "archived" });
  store.save({ ...task, id: "other", conversation_id: "other" });
  new ArchiveStore(store).setArchived("alice", ["archived"], true);

  const pending = wait("alice", {
    previews: { conversation_id: "chat" },
  });

  assert.equal(await holds(pending), false);
  const read = await pending;

  assert.deepEqual(
    read.previews?.tasks.map((t) => t.id),
    ["second", task.id],
  );
});

test("the view and previews include a write that lands while the view waits for projects", async (t) => {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());

  const task = completedTask(store);

  const read = await waitForUpdates(
    store,
    new Drafts(store.bus),
    new UpdateWaits(),
    "alice",
    { wait_ms: 0, previews: { conversation_id: "chat" } },
    async () => {
      store.save({ ...task, title: "Renamed" });

      return () => ({
        list: { tasks: [] },
        revision: store.revision("alice"),
        title: store.get(task.id, "alice").title,
      });
    },
  );

  const revision = store.revision("alice");

  assert.equal(read.revision, revision);

  assert.deepEqual(read.view, {
    list: { tasks: [] },
    revision,
    title: "Renamed",
  });

  assert.equal(read.previews?.tasks[0]?.title, "Renamed");
});
