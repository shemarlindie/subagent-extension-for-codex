import { providerTaskFacts } from "../../../../core/shared/providers/presentation.ts";
import { labelFromKey } from "../../../../core/shared/text.ts";
import type { Task } from "../../../app/state/types.ts";
import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../../shared/utils/user-date-time.ts";
import { formatDuration, taskRuntimeMs } from "../list/duration.ts";
import { hasRevision, workspaceFallbackReason } from "../task-workspace.ts";

export const ESTIMATED_COST_LABEL = "Estimated cost";

/** The task's project and limits, or sample text to size a placeholder. */
export function taskMeta(task?: Task) {
  const project = task
    ? [
        task.repository.split("/").at(-1),
        ...(hasRevision(task) ? [task.revision] : []),
        task.workspace_strategy === "current_repo"
          ? "project folder"
          : "isolated worktree",
      ].join(" · ")
    : "repository · revision · isolated worktree";

  const runtime = task?.budget.max_runtime_minutes;
  const cost = task?.budget.max_cost_usd;

  return {
    project,
    runtime:
      runtime === null ? "No runtime limit" : `${runtime ?? 20} min limit`,
    cost: cost === null ? "No cost limit" : `$${cost ?? 10} budget`,
  };
}

function taskDate(timestamp: string, preferences?: UserDateTimePreferences) {
  if (!Number.isFinite(Date.parse(timestamp))) return "Unavailable";

  return formatUserDateTime(timestamp, preferences, {
    second: undefined,
    timeZoneName: undefined,
  });
}

/**
 * What Details lists, by label and in order. `Changes` holds the place of the
 * change totals, which are read separately.
 */
export function taskFacts(
  task: Task,
  now: number,
  preferences?: UserDateTimePreferences,
) {
  return {
    "Task ID": task.id,
    Created: taskDate(task.created_at, preferences),
    "Latest activity": taskDate(task.updated_at, preferences),
    Description: task.description,
    Worker: `${task.provider} · ${labelFromKey(task.worker_profile)}`,
    ...providerTaskFacts(task),
    Model: task.model || "Worker default",
    Reasoning: task.reasoning_effort || "Worker default",
    ...(task.profile_instructions
      ? { "Custom instructions": task.profile_instructions }
      : {}),
    Workspace: task.workspace ?? "Preparing",
    ...(task.branch ? { Branch: task.branch } : {}),
    Changes: "",
    Repository: task.repository,
    ...(task.checkout_branch ? { "Launch branch": task.checkout_branch } : {}),
    "Workspace strategy":
      task.workspace_strategy === "current_repo"
        ? ["Project folder", workspaceFallbackReason(task)]
            .filter(Boolean)
            .join(". ")
        : "Isolated worktree",
    ...(hasRevision(task)
      ? { "Base commit": task.base_commit ?? task.revision }
      : {}),
    Session: task.session_id ?? "Not started",
    Turns: task.turn,
    "Runtime used": formatDuration(taskRuntimeMs(task, now)),
    [ESTIMATED_COST_LABEL]:
      task.cost_usd === undefined
        ? "Unavailable"
        : `$${task.cost_usd.toFixed(3)}`,
  };
}
