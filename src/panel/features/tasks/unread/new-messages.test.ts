import assert from "node:assert/strict";

import { test } from "vitest";

import type { ChatItem } from "../../../../core/shared/tasks/conversation/chat.ts";
import { childTurns } from "../chat/timeline/child-turns.ts";
import { newMessagesIndex } from "./new-messages.ts";

const message = (
  event_id: number,
  from: "user" | "parent" | "worker",
  turn = 1,
): ChatItem => ({
  kind: "message",
  id: `m${event_id}`,
  event_id,
  message: {
    id: `m${event_id}`,
    event_id,
    timestamp: "",
    turn,
    from,
    kind: "message",
    text: "",
  },
});

const outcome = (event_id: number, turn = 1): ChatItem => ({
  kind: "outcome",
  id: `o${event_id}`,
  event_id,
  timestamp: "",
  turn,
  outcome: "completed",
  runtime_ms: 0,
  cost_usd: 0,
});

const note = (event_id: number, kind: "compaction" | "failure"): ChatItem => ({
  kind: "note",
  id: `n${event_id}`,
  event_id,
  timestamp: "",
  note: kind,
  text: "",
});

test("new messages start at the first item from the task after what was read", () => {
  const items = [
    message(1, "user"),
    message(2, "worker"),
    message(3, "user"),
    note(4, "compaction"),
    message(5, "worker", 2),
  ];

  assert.equal(newMessagesIndex(items, 2), 4);
  assert.equal(newMessagesIndex(items, 0), 1);
  assert.equal(newMessagesIndex(items, 5), undefined);
  assert.equal(newMessagesIndex([...items, note(6, "failure")], 5), 5);
});

test("a new outcome shown with a read response puts the divider above that response", () => {
  const child: ChatItem = {
    kind: "child",
    id: "child-a",
    name: "Amber",
    turn: 1,
    event_id: 3,
    rows: [],
  };

  const request = message(1, "user");
  const response = message(2, "worker");
  const ending = outcome(4);

  assert.deepEqual(childTurns([request, child, response], 1).timeline, [
    request,
    response,
    child,
  ]);

  const finished = {
    ...child,
    lifecycle: "completed" as const,
    ended_event_id: 3,
  };

  const later = message(5, "worker");

  assert.deepEqual(
    childTurns([request, finished, response, later], 1).timeline,
    [request, response, finished, later],
  );

  const blue = {
    ...finished,
    id: "blue",
    name: "Blue",
    start: { event_id: 6, timestamp: "06" },
    event_id: 8,
    ended_event_id: 8,
  };

  assert.deepEqual(
    childTurns([request, finished, later, blue], 1).timeline.map(
      (item) => item.id,
    ),
    [request.id, finished.id, later.id, "start_blue", blue.id],
  );

  const { timeline } = childTurns([request, response, child, ending]);
  assert.deepEqual(timeline, [request, child, response, ending]);
  assert.equal(newMessagesIndex(timeline, 3), 2);
  assert.equal(newMessagesIndex([message(1, "user"), outcome(3)], 2), 1);
});
