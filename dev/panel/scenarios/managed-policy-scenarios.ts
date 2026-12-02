import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { profileLabels } from "../../../src/providers/codex/shared/settings.ts";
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

// Simulated managed policy limits both workspace-write profiles to Read only.
const codexLimits = (["ask", "auto"] as const).map((profile, index) => {
  const id = `preview-codex-limited-${profile}`;
  const timeline = new Timeline(id, at(150 + index), 39000 + index * 10);
  const label = profileLabels[profile];
  timeline.add("task.started", { turn: 1 });

  timeline.add("agent.limited", {
    setting: "permission_profile",
    requested: profile,
    effective: "read-only",
    reason: `Running with Read only. Managed policy blocks the workspace write access required by ${label}.`,
  });

  timeline.reply("I found the retry loop in the upload client.");
  timeline.add("task.completed");

  const task: Task = {
    ...taskBase,
    ...timestamps(150 + index, 1),
    ...worktree(id),
    session_id: `preview-session-${profile}`,
    runtime_ms: 6000,
    id,
    provider: "codex",
    model: "gpt-6-luna",
    worker_profile: "implementer",
    title: `Inspect upload retries with ${label}`,
    description: "Find the upload retry loop.",
    status: "completed",
    provider_options: {
      codex: {
        permission_profile: profile,
        approval_decider: "user",
        effective: { permission_profile: "read-only", subagents: true },
      },
    },
  };

  return { task, timeline };
});

export const managedPolicyTimelines = [
  limitedTask,
  loweredTask,
  ...codexLimits.map((entry) => entry.timeline),
];

export const managedPolicyTasks: Task[] = [
  ...codexLimits.map((entry) => entry.task),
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
