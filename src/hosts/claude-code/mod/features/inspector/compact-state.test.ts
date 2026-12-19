import { expect, test } from "vitest";

import type { TimelineItem } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { compactState } from "./compact-state.ts";

const message = (from: string, text: string, turn = 1) =>
  ({
    kind: "message",
    message: { kind: "message", from, text, turn },
  }) as TimelineItem;

const outcome = (result: string, turn = 2) =>
  ({ kind: "outcome", outcome: result, turn }) as TimelineItem;

const text = "Context compacted · 90K tokens → 12K summary";
const note = { kind: "note", note: "compaction", text } as TimelineItem;

// Compact pressed during a turn: the command is recorded before that turn's
// reply and runs in the next turn.
const turn = [
  message("user", "Fix the tests"),
  message("parent", "/compact"),
  message("worker", "Tests fixed."),
];

const steered = [...turn, outcome("completed", 1)];

const task = (status: Task["status"], turn = 2) => ({ status, turn });

test("a compact sent during a turn tracks the turn it runs in", () => {
  expect(compactState(task("queued", 1), steered)?.label).toBe("Queued");
  expect(compactState(task("running"), steered)?.label).toBe("Compacting…");

  expect(compactState(task("running"), [...steered, note])?.label).toBe(
    "Compacting…",
  );

  expect(
    compactState(task("completed"), [...steered, note, outcome("completed")]),
  ).toEqual({ label: "Compacted", text });
});

test("Compact returns after a failed compaction or a later message", () => {
  expect(
    compactState(task("failed"), [...steered, note, outcome("failed")]),
  ).toBe(undefined);

  // Automatic compaction in the turn the command waited for isn't its result.
  const auto = [...turn, note, outcome("completed", 1), outcome("failed")];
  expect(compactState(task("failed"), auto)).toBe(undefined);

  // A command queued ahead of it runs first, in its own turn.
  const behind = [...steered, outcome("completed"), note, outcome("failed", 3)];

  expect(compactState(task("failed", 3), behind)).toBe(undefined);

  expect(
    compactState(task("completed"), [
      ...steered,
      note,
      outcome("completed"),
      message("user", "Next step"),
    ]),
  ).toBe(undefined);
});
