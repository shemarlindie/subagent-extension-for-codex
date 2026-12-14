import { describe, expect, it } from "vitest";

import {
  event,
  task as taskWith,
} from "../../../../../core/shared/tasks/activity/activity-timeline-test-harness.ts";
import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import { activityRange, eventTurn, rangeTurns } from "./activity-range.ts";

const turn = (first: number, number: number) => [
  event(first, "task.started", { turn: number }),
  event(first + 1, "worker.note"),
  event(first + 2, "task.turn_ended", {
    turn: number,
    outcome: "completed",
    runtime_ms: 1000,
    cost_usd: null,
  }),
  event(first + 3, "task.completed"),
];

const ids = (events: { id: number }[]) => events.map((item) => item.id);

describe("activityRange", () => {
  const task = { ...taskWith("completed"), turn: 2 };
  const events = [...turn(1, 1), ...turn(5, 2)];

  const state = (focus?: number) =>
    ({
      events,
      ...(focus && {
        activityFocus: { task: task.id, turn: focus, request: 1 },
      }),
    }) as Snapshot;

  it("shows a turn the latest events hold without its neighbors", () => {
    expect(ids(activityRange(task, state(1)).events)).toEqual([1, 2, 3, 4]);
    expect(ids(activityRange(task, state(2)).events)).toEqual([5, 6, 7, 8]);
  });

  it("names each event's turn from the starts before it", () => {
    const latest = activityRange(task, state());

    expect(eventTurn(latest, event(6, "worker.note"))).toBe(2);

    // Events before the window can hold the start of its first turn.
    const trimmed = { ...latest, events: events.slice(1) };
    trimmed.dropped = { count: 1 } as NonNullable<typeof latest.dropped>;

    expect(eventTurn(trimmed, event(2, "worker.note"))).toBeUndefined();
  });
});

describe("rangeTurns", () => {
  it("leaves a turn in progress to the latest activity unless it is open", () => {
    const running = { ...taskWith("running"), turn: 3 };

    expect(rangeTurns(running)).toEqual([2, 1]);
    expect(rangeTurns(running, 3)).toEqual([3, 2, 1]);
    expect(rangeTurns({ ...running, status: "completed" })).toEqual([3, 2, 1]);
  });
});
