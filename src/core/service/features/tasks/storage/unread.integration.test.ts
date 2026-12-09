import assert from "node:assert/strict";

import { test } from "vitest";

import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { Store } from "./store.ts";

function fixture(t: { onTestFinished(fn: () => void): void }) {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());

  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Review",
    }),
    title: "Review",
    id: "read",
    owner: "alice",
    status: "running",
    created_at: "now",
    updated_at: "now",
    created_by: "user",
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
  };

  store.save(task);

  return { store, task };
}

test("a task is unread once it has a reply, outcome or request after what the user saw", (t) => {
  const { store, task } = fixture(t);

  // The user's own messages leave it read.
  store.event(task, "task.started", { turn: 1 });

  store.event(task, "task.instruction", {
    message: "More",
    message_id: "msg_more",
    from: "user",
    delivery: "queue",
  });

  assert.equal(store.readState(task.id).unread, false);

  const reply = store.event(task, "agent.reply", { text: "Done", turn: 1 });
  assert.equal(store.readState(task.id).unread, true);

  store.markRead(task, reply.id);
  assert.equal(store.readState(task.id).unread, false);

  for (const type of [
    "agent.message",
    "task.turn_ended",
    "task.failed",
    "agent.input_required",
  ]) {
    const event = store.eventOpaque(task, type);
    assert.equal(store.readState(task.id).unread, true, type);
    store.markRead(task, event.id);
    assert.equal(store.readState(task.id).unread, false, type);
  }
});

test("reading an earlier event never undoes a later one, nor marks events still to come", (t) => {
  const { store, task } = fixture(t);
  const first = store.event(task, "agent.reply", { text: "One", turn: 1 });
  store.markRead(task, first.id);
  const second = store.event(task, "agent.reply", { text: "Two", turn: 1 });

  assert.deepEqual(store.readState(task.id), {
    unread: true,
    through: first.id,
  });

  store.markRead(task, first.id);
  assert.equal(store.readState(task.id).unread, true);
  store.markRead(task, second.id);
  store.markRead(task, first.id);
  assert.equal(store.readState(task.id).unread, false);

  // A cursor past the newest event marks only what exists now.
  store.markRead(task, second.id + 100);
  store.event(task, "agent.reply", { text: "Three", turn: 1 });
  assert.equal(store.readState(task.id).unread, true);

  // Without a cursor, everything so far is read.
  store.markRead(task);
  assert.equal(store.readState(task.id).unread, false);
});

test("marking unread from an event leaves what came before it read, even moving the read point back", (t) => {
  const { store, task } = fixture(t);
  const first = store.event(task, "agent.reply", { text: "One", turn: 1 });
  const second = store.event(task, "agent.reply", { text: "Two", turn: 1 });
  store.markRead(task);

  store.markUnreadFrom(task, second.id);

  assert.deepEqual(store.readState(task.id), {
    unread: true,
    through: first.id,
  });

  store.markUnreadFrom(task, first.id);

  assert.deepEqual(store.readState(task.id), {
    unread: true,
    through: first.id - 1,
  });

  store.markRead(task);
  assert.equal(store.readState(task.id).unread, false);
});

test("marking read or unread announces a change without touching the task", (t) => {
  const { store, task } = fixture(t);
  const before = store.get(task.id, "alice");
  const revision = store.revision("alice");

  store.markUnread(task);
  const unread = store.revision("alice");
  assert.notEqual(unread, revision);

  store.markRead(task);
  assert.notEqual(store.revision("alice"), unread);
  assert.deepEqual(store.get(task.id, "alice"), before);
});

test("deleting a task deletes what the user saw of it", (t) => {
  const { store, task } = fixture(t);
  store.markUnread(task);
  store.delete(task.id, "alice");

  assert.deepEqual(
    store.database.client.prepare("SELECT * FROM task_read").all(),
    [],
  );
});

test("list state gives each listed task its own read state and latest reply", (t) => {
  const { store, task } = fixture(t);

  const save = (id: string, owner: string, conversation_id: string) => {
    const saved = { ...task, id, owner, conversation_id };
    store.save(saved);

    return saved;
  };

  const replied = save("replied", "alice", "one");
  const first = store.event(replied, "agent.reply", { text: "One", turn: 1 });
  store.event(replied, "agent.reply", { text: "Two", turn: 1 });
  store.markRead(replied, first.id);
  store.markUnread(save("marked", "alice", "two"));

  store.event(save("other", "bob", "one"), "agent.reply", {
    text: "Bob",
    turn: 1,
  });

  const ids = ["read", "replied", "marked"];
  const rows = store.list("alice", {}, true);

  assert.deepEqual(
    new Map(rows.map(({ task, read }) => [task.id, read])),
    new Map(ids.map((id) => [id, store.readState(id)])),
  );

  assert.deepEqual(
    store.list("alice", { conversation: "one" }).map(({ task }) => task.id),
    ["replied"],
  );

  assert.deepEqual(
    new Map(
      rows
        .filter(({ reply }) => reply)
        .map(({ task, reply }) => [task.id, reply]),
    ),
    new Map([["replied", store.latestEvent("replied", "agent.reply")]]),
  );
});

test("a task needs attention until it is completed, read and not blocked on the user", (t) => {
  const { store, task } = fixture(t);

  const attention = () =>
    store.database.client
      .prepare("SELECT attention FROM tasks WHERE id = ?")
      .get(task.id)?.attention;

  const save = (changes: Partial<Task>) =>
    store.save(Object.assign(task, changes));

  assert.equal(attention(), 1);
  store.event(task, "agent.reply", { text: "Done", turn: 1 });
  save({ status: "completed" });
  assert.equal(attention(), 1);
  store.markRead(task);
  assert.equal(attention(), 0);

  // A blocked reply needs the user's answer even once read.
  const blocked = store.event(task, "agent.reply", {
    text: "Which?",
    turn: 1,
    wrap_up: { recap: "Asked", blocked: true },
  });

  assert.equal(attention(), 1);
  store.markRead(task);
  assert.equal(attention(), 1);

  // A new turn moves past the blocked reply.
  save({ turn: 2 });
  assert.equal(attention(), 0);

  store.markUnread(task);
  assert.equal(attention(), 1);
  store.markRead(task);
  store.markUnreadFrom(task, blocked.id);
  assert.equal(attention(), 1);
  store.markRead(task);

  store.eventOpaque(task, "task.failed");
  assert.equal(attention(), 1);
  store.markRead(task);
  assert.equal(attention(), 0);

  save({ status: "running" });
  assert.equal(attention(), 1);
});
