import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  at,
  settingOptions,
  taskBase,
  timestamps,
  worktree,
} from "./scenario-context.ts";
import { begin, Timeline } from "./timeline.ts";

const limitedReply =
  "Removed the retry wrapper. Each edit stopped for your approval, as this task can't bypass prompts.";

// Managed policy turned the chosen mode off, so the task runs with the fallback.
const limitedTask = new Timeline("preview-policy-limited", at(120), 2600);
begin(limitedTask, ["Read", "Edit"]);

limitedTask.add("agent.limited", {
  setting: "permission_mode",
  requested: "bypassPermissions",
  effective: "default",
  reason:
    "Running with Ask for approval. Managed policy disables Bypass permission prompts.",
});

limitedTask.say(limitedReply);

limitedTask.finish(limitedReply, 1, {
  duration_ms: 41000,
  total_cost_usd: 0.12,
});

const loweredReply =
  "Mapped the three call sites that still read the legacy config.";

// The policy cap lowered the reasoning the task asked for.
const loweredTask = new Timeline("preview-policy-lowered", at(140), 2600);
begin(loweredTask, ["Grep", "Read"]);

loweredTask.add("agent.limited", {
  setting: "reasoning_effort",
  requested: "xhigh",
  effective: "high",
  reason: "Running with High reasoning. Managed policy doesn't allow Xhigh.",
});

loweredTask.say(loweredReply);

loweredTask.finish(loweredReply, 1, {
  duration_ms: 23000,
  total_cost_usd: 0.07,
});

const codex = new Timeline("preview-codex-limited-ask", at(150), 39000);
codex.add("task.started", { turn: 1 });

codex.add("agent.limited", {
  setting: "permission_profile",
  requested: "ask",
  effective: "read-only",
  reason:
    "Running with Read only. Managed policy blocks the workspace write access required by Ask for approval.",
});

codex.reply("I found the retry loop in the upload client.");
codex.add("task.completed");

export const managedPolicyTimelines = [limitedTask, loweredTask, codex];

export const managedPolicyTasks: Task[] = [
  {
    ...taskBase,
    ...timestamps(150, 1),
    ...worktree(codex.taskId),
    session_id: "preview-session-ask",
    runtime_ms: 6000,
    id: codex.taskId,
    provider: "codex",
    model: "gpt-6-luna",
    worker_profile: "implementer",
    title: "Inspect upload retries with Ask for approval",
    description: "Find the upload retry loop.",
    status: "completed",
    provider_options: {
      codex: {
        permission_profile: "ask",
        approval_decider: "user",
        effective: {
          home: "/demo/.codex",
          permission_profile: "read-only",
          subagents: true,
        },
      },
    },
  },
  {
    ...taskBase,
    id: "preview-policy-limited",
    title: "Clean up the upload retries",
    description: "Remove the retry wrapper the upload client no longer needs.",
    worker_profile: "implementer",
    status: "completed",
    turn: 1,
    provider_options: {
      claude: {
        ...settingOptions().claude,
        permission_mode: "bypassPermissions",
        permission_source: "task",
        effective: { permission_mode: "default" },
      },
    },
    runtime_ms: 41000,
    cost_usd: 0.12,
    ...timestamps(120, 3),
  },
  {
    ...taskBase,
    id: "preview-policy-lowered",
    title: "Find legacy config readers",
    description: "List the call sites that still read the legacy config.",
    worker_profile: "researcher",
    reasoning_effort: "xhigh",
    status: "completed",
    turn: 1,
    provider_options: {
      claude: {
        ...settingOptions().claude,
        permission_mode: "plan",
        permission_source: "profile",
        effective: { effort: "high" },
      },
    },
    runtime_ms: 23000,
    cost_usd: 0.07,
    ...timestamps(140, 3),
  },
];
