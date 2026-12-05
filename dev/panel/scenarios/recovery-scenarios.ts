import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { taskBase, timestamps } from "./scenario-context.ts";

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
