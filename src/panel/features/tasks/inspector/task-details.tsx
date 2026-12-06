import type { ReactNode } from "react";

import { providerTaskFacts } from "../../../../core/shared/providers/presentation.ts";
import { labelFromKey } from "../../../../core/shared/text.ts";
import type { Task } from "../../../app/state/types.ts";
import { ClampedText } from "../../../shared/components/clamped-text/clamped-text.tsx";
import { LoadingSwap } from "../../../shared/components/loading-skeleton/loading-swap.tsx";
import { useNow } from "../../../shared/utils/use-now.ts";
import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../../shared/utils/user-date-time.ts";
import { changesSummary } from "../../changes/read-changes.ts";
import type { ChangeCountsState } from "../../changes/types.ts";
import { WorktreeActions } from "../../changes/worktree-actions.tsx";
import {
  formatDuration,
  runtimeLive,
  taskRuntimeMs,
} from "../list/duration.ts";
import { hasRevision, workspaceFallbackReason } from "../task-workspace.ts";
import {
  ESTIMATED_COST_LABEL,
  EstimatedCostLabel,
} from "./estimated-cost-label.tsx";
import { TaskDetailsMeta } from "./task-details-meta.tsx";
import {
  ChangesSkeleton,
  TaskDetailsSkeleton,
} from "./task-details-skeleton.tsx";

type TaskDetailsProps = {
  task?: Task;
  /** The selected task's change totals, read live for the tab count and Details. */
  counts?: ChangeCountsState;
  /** The host's locale and time zone, as used by Chat and Activity. */
  preferences?: UserDateTimePreferences;
};

// Facts that keep the user's line breaks.
const multilineFacts = new Set(["Description", "Custom instructions"]);

/** The changes fact: a live summary, or why there is none. */
function ChangesFact({ counts }: { counts?: ChangeCountsState }) {
  return (
    <LoadingSwap
      as="span"
      className="task-details-value-swap loading-swap-inline task-details-changes-value-swap"
      loading={!counts?.data && !counts?.error}
      busy={false}
      skeleton={<ChangesSkeleton />}
    >
      {counts?.error || (counts?.data && changesSummary(counts.data))}
    </LoadingSwap>
  );
}

function taskDate(timestamp: string, preferences?: UserDateTimePreferences) {
  if (!Number.isFinite(Date.parse(timestamp))) return "Unavailable";

  return (
    <time
      dateTime={timestamp}
      title={formatUserDateTime(timestamp, preferences, {
        timeZoneName: undefined,
      })}
    >
      {formatUserDateTime(timestamp, preferences, {
        second: undefined,
        timeZoneName: undefined,
      })}
    </time>
  );
}

export function TaskDetails({ task, counts, preferences }: TaskDetailsProps) {
  const now = useNow(Boolean(task && runtimeLive(task)));

  const facts: Record<string, ReactNode> | undefined = task
    ? {
        "Task ID": task.id,
        Created: taskDate(task.created_at, preferences),
        "Latest activity": taskDate(task.updated_at, preferences),
        // Clamped so the facts below stay in view. Each task starts clamped.
        Description: (
          <ClampedText key={task.id} className="task-description">
            {task.description}
          </ClampedText>
        ),
        Worker: `${task.provider} · ${labelFromKey(task.worker_profile)}`,
        ...providerTaskFacts(task),
        Model: task.model || "Worker default",
        Reasoning: task.reasoning_effort || "Worker default",
        ...(task.profile_instructions
          ? { "Custom instructions": task.profile_instructions }
          : {}),
        Workspace: task.workspace ?? "Preparing",
        ...(task.branch ? { Branch: task.branch } : {}),
        Changes: <ChangesFact counts={counts} />,
        Repository: task.repository,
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
      }
    : undefined;

  return (
    <LoadingSwap
      className="task-details-loading-swap"
      loading={!task}
      busy={false}
      skeleton={<TaskDetailsSkeleton task={task} facts={facts} />}
    >
      {task && facts ? (
        <div className="task-details">
          <TaskDetailsMeta task={task} />
          <dl className="facts">
            {Object.entries(facts).map(([label, value]) => (
              <div className="fact" key={label}>
                <dt>
                  {label === ESTIMATED_COST_LABEL ? (
                    <EstimatedCostLabel />
                  ) : (
                    label
                  )}
                </dt>
                <dd
                  className={
                    multilineFacts.has(label)
                      ? "task-fact-multiline"
                      : undefined
                  }
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {counts?.data && <WorktreeActions task={task} changes={counts} />}
        </div>
      ) : null}
    </LoadingSwap>
  );
}
