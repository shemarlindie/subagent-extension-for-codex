import type { PanelTask } from "./task-list.ts";
import { blockedOnUser } from "./wrap-up.ts";

/** Status inputs shared by full task rows and compact conversation previews. */
export type TaskStatusFields = Pick<
  PanelTask,
  "status" | "turn" | "live_activity"
> & {
  error?: string | null;
  error_code?: string | null;
  pending_input?: { tool: string } | null;
  reply?: { turn: number; blocked?: true };
};

/**
 * A turn you stopped. Its stop clears any error, while a service restart
 * leaves one asking you to continue.
 */
export const stopped = (task: Pick<TaskStatusFields, "status" | "error">) =>
  task.status === "interrupted" && !task.error;

// Limits you set, named so they read apart from errors.
const LIMIT_LABELS: Partial<Record<string, string>> = {
  cost_budget_exhausted: "Cost limit reached",
  runtime_budget_exhausted: "Runtime limit reached",
  error_max_turns: "Turn limit reached",
};

export const statusLabel = (task: TaskStatusFields) => {
  if (task.pending_input || blockedOnUser(task, task.reply)) {
    return "Needs input";
  }

  if (stopped(task)) return "Stopped";
  // Running reads as Working, the name of its filter.
  if (task.status === "running") return "Working";

  const limit =
    task.status === "failed" && task.error_code
      ? LIMIT_LABELS[task.error_code]
      : undefined;

  return limit ?? task.status.charAt(0).toUpperCase() + task.status.slice(1);
};

export type RowKind = PanelTask["status"] | "input" | "paused";

// Live activity can mark a running task as failed, paused, or waiting for input.
function rowKind(
  task: TaskStatusFields,
  activity: TaskStatusFields["live_activity"],
): RowKind {
  if (task.pending_input || blockedOnUser(task, task.reply)) return "input";
  if (activity?.state === "failed") return "failed";
  if (activity?.text.startsWith("Needs input")) return "input";
  if (activity?.text === "Waiting for rate limit reset") return "paused";

  return task.status;
}

export function rowStatus(task: TaskStatusFields) {
  const activity = task.status === "running" ? task.live_activity : undefined;
  const kind = rowKind(task, activity);

  const label =
    activity &&
    (kind === "failed" || kind === "paused" || kind === "input") &&
    !task.pending_input
      ? activity.text
      : statusLabel(task);

  return {
    kind,
    label:
      activity?.text === "Context compaction failed"
        ? "Compaction failed"
        : label,
  };
}
