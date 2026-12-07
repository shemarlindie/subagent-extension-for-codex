import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps, worktree } from "./scenario-context.ts";
import { begin, Timeline } from "./timeline.ts";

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

const crashError =
  "Claude exited unexpectedly. A command may still be running in this worktree.";

/**
 * The worker exited mid-turn and left uncommitted edits in its worktree. The
 * turn is held for Retry turn, and removing the worktree or deleting the task
 * warns first. Its repository comes from change-fixtures.ts.
 */
export const crashedWorktreeTask: Task = {
  ...taskBase,
  id: "preview-crashed-worktree",
  title: "Rename the session store",
  description: "Rename SessionStore to SessionRegistry and update its callers.",
  worker_profile: "implementer",
  ...worktree("preview-crashed-worktree"),
  status: "failed",
  error: crashError,
  error_code: "execution_lost",
  retry_pending: true,
  queue_paused: true,
  runtime_ms: 42000,
  ...timestamps(120, 2),
};

export const crashedWorktree = new Timeline(
  crashedWorktreeTask.id,
  at(120),
  1200,
);

begin(crashedWorktree, ["Read", "Edit", "Bash"]);
crashedWorktree.toolStart("Bash", { command: "npm run build -- --watch" });

crashedWorktree.add("task.turn_ended", {
  turn: 1,
  outcome: "failed",
  runtime_ms: 42000,
  cost_usd: 0.12,
});

crashedWorktree.add("task.failed", {
  error: crashError,
  error_code: "execution_lost",
});
