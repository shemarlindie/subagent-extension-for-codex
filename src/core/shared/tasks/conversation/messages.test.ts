import assert from "node:assert/strict";

import { test } from "vitest";

import { decodedEvent } from "../../events/decode.ts";
import { startSchema, type Task } from "../model.ts";
import { conversation } from "./messages.ts";

const task: Task = {
  ...startSchema.parse({
    provider: "claude",
    repository: "/repo",
    description: "Review the parser",
  }),
  id: "task",
  title: "Review the parser",
  owner: "alice",
  created_by: "parent",
  status: "completed",
  created_at: "2026-10-07T10:00:00Z",
  updated_at: "2026-10-07T10:00:00Z",
  instructions_sent: 0,
  pending_steers: [],
  queue: [],
  turn: 2,
  runtime_ms: 0,
};

const event = (id: number, type: string, data: Record<string, unknown>) =>
  decodedEvent({
    id,
    task_id: "task",
    type,
    timestamp: `2026-10-07T10:00:${String(id).padStart(2, "0")}Z`,
    data,
  });

const said = (
  id: number,
  text: string,
  messageId: string,
  parent: string | null = null,
) =>
  event(id, "agent.message", {
    role: "assistant",
    message_id: messageId,
    parent_tool_use_id: parent,
    text,
  });

test("a conversation has the request, messages, worker messages and replies in order", () => {
  const messages = conversation(task, [
    event(1, "task.started", { turn: 1 }),
    said(2, "Looking at the lexer first.", "sdk_1"),
    said(3, "A subagent's note.", "sdk_sub", "toolu_1"),
    said(4, "The parser is fine.", "sdk_2"),
    said(5, "One check is missing.", "sdk_2"),
    event(6, "agent.reply", {
      text: "One check is missing.",
      turn: 1,
    }),
    event(7, "task.instruction", {
      message_id: "msg_1",
      message: "Add the check",
      from: "user",
      delivery: "steer",
    }),
    event(8, "task.started", { turn: 2 }),
    event(9, "agent.reply", { text: "Added it.", turn: 2 }),
  ]);

  assert.deepEqual(
    messages.map((m) => [m.id, m.event_id, m.turn, m.from, m.kind, m.text]),
    [
      ["request", 0, 1, "parent", "request", "Review the parser"],
      ["sdk_1", 2, 1, "worker", "message", "Looking at the lexer first."],
      // Text blocks of one SDK message join; the reply that repeats the
      // turn's last message takes its place and id.
      [
        "sdk_2",
        6,
        1,
        "worker",
        "reply",
        "The parser is fine.\n\nOne check is missing.",
      ],
      ["msg_1", 7, 1, "user", "message", "Add the check"],
      ["reply_9", 9, 2, "worker", "reply", "Added it."],
    ],
  );
});

test("a visual's line leaves the reply to the turn's message, and a new version moves to its turn", () => {
  const visual = (id: number, title: string) =>
    event(id, "agent.visual", {
      visual: 1,
      title,
      file: `1-${id}.svg`,
      mime_type: "image/svg+xml",
      bytes: 6,
    });

  const messages = conversation(
    task,
    [
      event(1, "task.started", { turn: 1 }),
      said(2, "Here's the chart.", "sdk_1"),
      visual(3, "Chart"),
      event(4, "agent.reply", { text: "Here's the chart.", turn: 1 }),
      event(5, "task.started", { turn: 2 }),
      visual(6, "Chart, fixed"),
    ],
    (file) => `/visuals/published/${file}`,
  );

  assert.deepEqual(
    messages.map((m) => [m.id, m.event_id, m.turn, m.kind, m.path]),
    [
      ["request", 0, 1, "request", undefined],
      ["sdk_1", 4, 1, "reply", undefined],
      ["visual_1", 6, 2, "visual", "/visuals/published/1-6.svg"],
    ],
  );
});

test("sent messages show whether a turn has taken them yet", () => {
  const messages = conversation(
    {
      ...task,
      pending_steers: [{ id: "msg_pending", message: "Soon", from: "user" }],
      queue: [
        {
          id: "msg_left",
          message: "Left over",
          from: "parent",
          delivery: "steer",
          recorded: true,
        },
      ],
    },
    [
      event(1, "task.instruction", {
        message_id: "msg_pending",
        message: "Soon",
        from: "user",
        delivery: "steer",
      }),
      event(2, "task.instruction", {
        message_id: "msg_left",
        message: "Left over",
        from: "parent",
        delivery: "steer",
      }),
    ],
  );

  assert.deepEqual(
    messages.slice(1).map((m) => [m.id, m.state]),
    [
      ["msg_pending", "pending_steer"],
      ["msg_left", "queued"],
    ],
  );
});
