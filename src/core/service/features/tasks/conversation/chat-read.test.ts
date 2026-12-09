import assert from "node:assert/strict";

import { test } from "vitest";

import { chatItems } from "../../../../shared/tasks/conversation/chat.ts";
import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { Attachments } from "../../attachments/attachments.ts";
import { Store } from "../storage/store.ts";
import { TaskFolders } from "../storage/task-folders.ts";
import { chatRead } from "./chat-read.ts";

const baseTask: Task = {
  ...startSchema.parse({
    provider: "claude",
    repository: "/repo",
    description: "Move them",
  }),
  id: "task",
  title: "Move them",
  owner: "alice",
  created_by: "user",
  status: "failed",
  created_at: "",
  updated_at: "",
  instructions_sent: 0,
  pending_steers: [],
  queue: [],
  turn: 1,
  runtime_ms: 0,
};

// Listing reads only the database, so the folders are never made.
const unusedAttachments = (store: Store) =>
  new Attachments(store, new TaskFolders("/unused/tasks"), "/unused/staged");

test("Chat cursors return the same items as a full read and list attachments with their messages", (t) => {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());
  const attachments = unusedAttachments(store);

  const task = baseTask;

  store.save(task);

  const note = {
    message_id: "request",
    position: 1,
    title: "Note",
    summary: "A decision.",
    format: "text",
    source: "inline",
    chars: 6,
    lines: 1,
  } as const;

  attachments.save(task.id, [{ ...note, file: "request-1-note.txt" }]);
  const block = { role: "assistant", message_id: "msg_1" } as const;
  store.event(task, "task.started", { turn: 1 });
  // Two text blocks of one message merge into one item at the later event.
  store.event(task, "agent.message", { ...block, text: "Half" });
  store.eventOpaque(task, "claude.activity", { type: "assistant" });
  store.event(task, "agent.message", { ...block, text: "Rest" });

  store.event(task, "task.turn_ended", {
    turn: 1,
    outcome: "failed",
    runtime_ms: 1,
    cost_usd: 0,
  });

  // The failure rewrites the outcome row at its own event.
  store.event(task, "task.failed", { error_code: "cost_budget_exhausted" });
  store.eventOpaque(task, "claude.activity", { type: "result" });

  // A follow-up and its attachment, listed with it on every page it's on.
  const followUp = { ...note, message_id: "msg_follow", title: "Log" };
  attachments.save(task.id, [{ ...followUp, file: "msg_follow-1-log.txt" }]);

  store.event(task, "task.instruction", {
    message_id: "msg_follow",
    message: "Try again",
    from: "parent",
    delivery: "steer",
  });

  const newest = store.lastEventId(task.id);
  const all = chatItems(task, store.chatEvents(task.id));
  const [request] = all;
  const sent = all.at(-1);
  assert.equal(request?.kind, "message");
  assert.equal(sent?.kind, "message");
  request.message.attachments = [note];
  sent.message.attachments = [followUp];
  const chatNewest = Math.max(...all.map((item) => item.event_id));

  for (let after = 0; after <= newest + 1; after++) {
    assert.deepEqual(
      chatRead(store, attachments, task, { after }),
      {
        items: all.filter(
          (item) =>
            item.event_id > after || (after === 0 && item.event_id === 0),
        ),
        next_cursor: Math.max(after, chatNewest),
      },
      `after ${after}`,
    );
  }
});

test("Chat replaces interleaved child entries in their own turn across incremental and full reads", (t) => {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());

  const task: Task = { ...baseTask, provider: "codex", status: "running" };

  store.save(task);
  const attachments = unusedAttachments(store);
  const read = (after = 0) => chatRead(store, attachments, task, { after });

  const origin = {
    thread_id: "child-a0000001",
    turn_id: "child-turn",
    parent_thread_id: "parent",
  };

  const shell = {
    id: "read",
    name: "Shell",
    agent_origin: origin,
    input: { command: "cat first" },
  };

  store.event(task, "task.started", { turn: 1 });
  store.event(task, "tool.started", shell);

  store.event(task, "agent.message", {
    role: "assistant",
    text: "Root update",
  });

  const initial = read();
  const first = initial.items.find((i) => i.kind === "child");
  assert.equal(first?.kind, "child");
  assert.equal(first.name, "Child a0000001");
  assert.equal(first.start, undefined);

  const marker = {
    id: "spawn",
    name: "Started Second",
    child_lifecycle: {
      kind: "started" as const,
      thread_id: "second",
      name: "Second",
    },
    agent_origin: origin,
  };

  const start = store.event(task, "tool.started", marker);
  store.event(task, "tool.completed", marker);
  store.event(task, "tool.completed", { ...shell, error: true });

  store.event(task, "agent.message", {
    role: "assistant",
    text: "First result",
    phase: "final_answer",
    agent_origin: origin,
  });

  store.event(task, "agent.reply", { turn: 1, text: "Parent answer" });
  const incremental = read(initial.next_cursor);
  const updated = incremental.items.find((i) => i.id === first.id);
  assert.equal(updated?.kind, "child");

  assert.deepEqual(
    updated.rows.map((row) => [row.kind, row.failed, row.text]),
    [
      ["tool", true, "Shell · cat first"],
      ["result", undefined, "First result"],
    ],
  );

  assert.equal(updated.lifecycle, undefined);

  const second = incremental.items.find(
    (i) => i.kind === "child" && i.name === "Second",
  );

  assert.equal(second?.kind, "child");

  assert.deepEqual(second.start, {
    event_id: start.id,
    timestamp: start.occurred_at ?? start.timestamp,
  });

  assert.equal(second.lifecycle, "started");
  assert.deepEqual(second.rows, []);

  assert.deepEqual(
    read().items.flatMap((item) =>
      item.kind === "message" ? [item.message.text] : [],
    ),
    [task.description, "Root update", "Parent answer"],
  );

  const merged = new Map(initial.items.map((i) => [i.id, i]));
  for (const item of incremental.items) merged.set(item.id, item);
  assert.deepEqual([...merged.values()], read().items);

  // A parent can send another assignment to the same finished native thread.
  store.event(task, "tool.completed", {
    id: "finished",
    child_lifecycle: { thread_id: origin.thread_id, kind: "completed" },
  });

  const finished = read(incremental.next_cursor);
  const completed = finished.items.find((item) => item.id === first.id);
  assert.equal(completed?.kind, "child");
  assert.equal(completed.lifecycle, "completed");
  assert.equal(completed.ended_event_id, finished.next_cursor);

  store.event(task, "tool.started", {
    ...shell,
    id: "follow-up",
    agent_origin: { ...origin, turn_id: "follow-up" },
  });

  const follow = read(finished.next_cursor);
  const resumed = follow.items.find((item) => item.id === first.id);
  assert.equal(resumed?.kind, "child");
  assert.equal(resumed.lifecycle, undefined);
  assert.equal(resumed.ended_event_id, undefined);
  assert.equal(resumed.rows.length, 3);
  store.event(task, "task.started", { turn: 2 });

  store.event(task, "agent.message", {
    role: "assistant",
    text: "Back again",
    agent_origin: { ...origin, turn_id: "next-turn" },
  });

  const next = read(follow.next_cursor).items;
  assert.equal(next.length, 1);
  const secondTurn = next[0];
  assert.equal(secondTurn?.kind, "child");
  assert.equal(secondTurn.turn, 2);
  assert.notEqual(secondTurn.id, first.id);

  const cursor = read().next_cursor;

  store.event(task, "agent.message", {
    agent_origin: { ...origin, turn_id: "follow-up" },
    service_turn: 1,
    role: "assistant",
    phase: "final_answer",
    text: "Finished the earlier assignment",
  });

  store.event(task, "tool.completed", {
    id: "late-finish",
    service_turn: 1,
    child_lifecycle: { thread_id: origin.thread_id, kind: "completed" },
  });

  const late = read(cursor).items;
  assert.equal(late.length, 1);
  assert.equal(late[0]?.kind, "child");
  assert.equal(late[0].id, first.id);
  assert.equal(late[0].lifecycle, "completed");
  assert.equal(late[0].rows.at(-1)?.text, "Finished the earlier assignment");

  assert.deepEqual(
    read().items.find((item) => item.id === secondTurn.id),
    secondTurn,
  );
});

test("a read with the panel's last item keeps newer items back until it asks for their page", (t) => {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());
  const task: Task = { ...baseTask, status: "completed" };
  store.save(task);
  const attachments = unusedAttachments(store);

  for (let turn = 1; turn <= 3; turn++) {
    store.event(task, "task.started", { turn });

    for (let n = 0; n < 30; n++) {
      store.event(task, "agent.message", {
        role: "assistant",
        text: `${turn}.${n}`,
      });
    }

    store.event(task, "task.turn_ended", {
      turn,
      outcome: "completed",
      runtime_ms: 1,
      cost_usd: 0,
    });
  }

  const all = chatItems(task, store.chatEvents(task.id));
  const firstTurnEnd = all.findIndex((item) => item.kind === "outcome");
  const after = chatRead(store, attachments, task, { after: 0 }).next_cursor;
  const read = { after, to: all[firstTurnEnd]?.id };

  // Nothing is newer than the cursor, so the panel's window stands.
  assert.deepEqual(chatRead(store, attachments, task, read), {
    items: [],
    newer: true,
    next_cursor: after,
  });

  const page = chatRead(store, attachments, task, { ...read, newer: true });
  assert.deepEqual(page.later, all.slice(firstTurnEnd + 1));
  assert.equal(page.newer, undefined);

  // Unread from the first turn, a first read keeps later turns back unless it
  // asks for the latest page.
  store.markUnreadFrom(task, all[1]?.event_id ?? 0);
  assert.equal(chatRead(store, attachments, task, { after: 0 }).newer, true);
  const latest = chatRead(store, attachments, task, { after: 0, latest: true });
  assert.equal(latest.items.at(-1)?.id, all.at(-1)?.id);
  assert.equal(latest.newer, undefined);
});
