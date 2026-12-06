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

export const stoppingWorkerTask: Task = {
  ...uncertainDeliveryTask,
  id: "preview-stopping-worker",
  title: "Update the changelog",
  description: "Update the changelog.",
  status: "interrupted",
  error: "Service restarted; send a message to continue.",
  queue_paused: undefined,
  queue: [
    {
      id: "next",
      from: "user",
      message: "Add the release date.",
      delivery: "queue",
    },
  ],
  worker: { owner: "fixture-service", sent_before: 0, state: { pid: 1 } },
  ...timestamps(117, 1),
};
