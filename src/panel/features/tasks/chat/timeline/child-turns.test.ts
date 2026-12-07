import assert from "node:assert/strict";

import { test } from "vitest";

import {
  event,
  task,
} from "../../../../../core/shared/tasks/activity/activity-timeline-test-harness.ts";
import { chatItems } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { childStatus, childTurns } from "./child-turns.ts";

test("a recovered launch keeps its time and leaves earlier results and parent messages in place", () => {
  const parent = { ...task("completed"), provider: "codex" };
  const launchTime = "1970-01-01T00:00:00.000Z";

  const marker = (
    id: number,
    name: string,
    kind: "started" | "completed",
    started_at?: string,
  ) =>
    event(id, "tool.completed", {
      id: String(id),
      child_lifecycle: { thread_id: name, name, kind },
      started_at,
    });

  const update = (id: number, text: string) =>
    event(id, "agent.message", { role: "assistant", message_id: text, text });

  const events = [
    event(1, "agent.message", {
      role: "assistant",
      text: "Reading.",
      agent_origin: {
        thread_id: "Amber",
        turn_id: "a",
        parent_thread_id: "parent",
      },
    }),
    update(2, "Checking Amber."),
  ];

  const timeline = () =>
    childTurns(chatItems(parent, events), parent.turn).timeline;

  const order = () => timeline().map((item) => item.id);
  assert.deepEqual(order(), ["request", "Checking Amber.", "child_1_Amber"]);

  events.push(
    marker(3, "Amber", "completed"),
    update(4, "Checking Blue."),
    marker(5, "Blue", "started"),
    marker(6, "Blue", "completed"),
  );

  const prefix = ["request", "Checking Amber."];

  const results = [
    "child_1_Amber",
    "Checking Blue.",
    "start_child_1_Blue",
    "child_1_Blue",
  ];

  assert.deepEqual(order(), [...prefix, ...results]);

  events.push(marker(7, "Amber", "started", launchTime));
  const recovered = timeline();

  assert.deepEqual(
    recovered.map((item) => item.id),
    [...prefix, "start_child_1_Amber", ...results],
  );

  const start = recovered.find((item) => item.kind === "child-start");
  assert.equal(start?.timestamp, launchTime);
});

test("a Claude child shows its finish marker's summary as its result, and an error as a failure", () => {
  const parent = task("completed");

  const finish = (id: number, thread: string, error: boolean) =>
    event(id, "tool.completed", {
      id: String(id),
      child_lifecycle: { thread_id: thread, name: thread, kind: "completed" },
      error,
      content: `${thread} summary`,
    });

  const children = chatItems(parent, [
    finish(1, "Changelog", false),
    finish(2, "Tests", true),
  ]).filter((item) => item.kind === "child");

  assert.deepEqual(
    children.map((child) => [
      child.name,
      childStatus(child, false),
      child.rows.map((row) => [row.kind, row.text]),
    ]),
    [
      ["Changelog", "Finished", [["result", "Changelog summary"]]],
      // The error doesn't replace the name.
      ["Tests", "Failed", [["result", "Tests summary"]]],
    ],
  );
});
