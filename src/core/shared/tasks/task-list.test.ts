import assert from "node:assert/strict";

import { test } from "vitest";

import {
  previewEvents,
  previewTasks,
} from "../../../../dev/panel/scenarios/fixtures.ts";
import { previewTool } from "../../../../dev/panel/scenarios/tools.ts";
import { decodedEvent } from "../events/decode.ts";
import type { Event } from "../events/types.ts";
import { panelTask, type PanelTask } from "./task-list.ts";

test("preview task listing exposes the latest rate limit and provider failure summaries", () => {
  const { tasks } = previewTool("app_list_tasks", {
    conversation_id: null,
  }) as { tasks: PanelTask[] };

  for (const [title, expected] of [
    [
      "Live: waiting for a rate limit",
      { text: "Waiting for rate limit reset", state: "info" },
    ],
    [
      "Live: provider failure",
      { text: "Context compaction failed", state: "failed" },
    ],
  ] as const) {
    const task = tasks.find((task) => task.title === title);
    assert.ok(task);
    assert.deepEqual(task.live_activity, expected);
    const source = previewTasks.find((source) => source.id === task.id);
    assert.ok(source);
    assert.equal("live_activity" in source, false);
  }

  for (const task of tasks.filter((task) => task.status !== "running")) {
    assert.equal(task.live_activity, undefined);
  }
});

test("list summaries recover after subsequent work and disappear when the task stops", () => {
  for (const title of [
    "Live: waiting for a rate limit",
    "Live: provider failure",
  ]) {
    const task = previewTasks.find((task) => task.title === title);
    assert.ok(task);
    const events = previewEvents.filter((event) => event.task_id === task.id);
    const before = panelTask(task, events);
    assert.ok(before.live_activity);
    assert.notEqual(before.live_activity.state, "running");

    const continued: Event = decodedEvent({
      id: Math.max(...events.map((event) => event.id)) + 1,
      task_id: task.id,
      timestamp: task.updated_at,
      type: "task.started",
      data: { turn: 2 },
    });

    assert.deepEqual(panelTask(task, [...events, continued]).live_activity, {
      text: "Working",
      state: "running",
    });

    for (const status of [
      "waiting",
      "interrupted",
      "completed",
      "failed",
    ] as const) {
      assert.equal(
        panelTask({ ...task, status }, events).live_activity,
        undefined,
      );
    }

    assert.equal("live_activity" in task, false);
  }
});
