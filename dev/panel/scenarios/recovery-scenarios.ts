import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { taskBase, timestamps } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";

export const uncertainDeliveryTask: Task = {
  ...taskBase,
  id: "preview-uncertain-steer",
  title: "Review the release summary",
  description: "Review the release summary.",
  provider: "codex",
  workspace: "/demo/worktrees/release-summary",
  session_id: "fixture-native-session",
  model: "gpt-6-luna",
  reasoning_effort: "low",
  provider_options: {
    codex: {
      permission_profile: "ask",
      approval_decider: "parent_agent",
      subagents: true,
      effective: {
        home: "/demo/.codex",
        permission_profile: "read-only",
        model: "gpt-6-luna",
        effort: "low",
        subagents: false,
      },
    },
  },
  status: "failed",
  queue_paused: true,
  queue: [
    {
      id: "uncertain",
      from: "user",
      message: "Check the release notes first.",
      delivery: "steer",
      recorded: true,
      submission: "uncertain",
    },
    {
      id: "later",
      from: "user",
      message: "Then review the examples.",
      delivery: "queue",
    },
  ],
  ...timestamps(118, 1),
};

export const heldTurnTask: Task = {
  ...taskBase,
  id: "preview-held-turn",
  title: "Review the migration notes",
  description: "Review the migration notes.",
  provider: "codex",
  status: "failed",
  retry_pending: true,
  error_code: "turn_reconciliation_held",
  error: "Codex has not confirmed the original turn.",
  queue_paused: true,
  queue: [
    {
      id: "later",
      from: "user",
      message: "Check the examples next.",
      delivery: "queue",
    },
  ],
  ...timestamps(122, 1),
};

export const heldTurnTimeline = new Timeline(
  heldTurnTask.id,
  heldTurnTask.created_at,
  580000,
);

heldTurnTimeline.add("task.failed", {
  error_code: heldTurnTask.error_code,
  error: heldTurnTask.error,
});

export const retiringTurnTask: Task = {
  ...heldTurnTask,
  id: "preview-retiring-turn",
  title: "Check the migration examples",
  description: "Check the migration examples.",
  error_code: "turn_abandonment_pending",
  error: undefined,
};

export const retiringTurnTimeline = new Timeline(
  retiringTurnTask.id,
  retiringTurnTask.created_at,
  581000,
);

retiringTurnTimeline.add("task.control_requested", {
  status: "interrupted",
});
