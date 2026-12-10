import type { ReactNode } from "react";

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
import { runtimeLive } from "../list/duration.ts";
import { EstimatedCostLabel } from "./estimated-cost-label.tsx";
import { TaskDetailsMeta } from "./task-details-meta.tsx";
import {
  ChangesSkeleton,
  TaskDetailsSkeleton,
} from "./task-details-skeleton.tsx";
import { ESTIMATED_COST_LABEL, taskFacts } from "./task-facts.ts";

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

type TaskDateProps = {
  timestamp: string;
  preferences?: UserDateTimePreferences;
  children: ReactNode;
};

/** A date whose tooltip adds its seconds. */
function TaskDate({ timestamp, preferences, children }: TaskDateProps) {
  if (!Number.isFinite(Date.parse(timestamp))) return children;

  return (
    <time
      dateTime={timestamp}
      title={formatUserDateTime(timestamp, preferences, {
        timeZoneName: undefined,
      })}
    >
      {children}
    </time>
  );
}

export function TaskDetails({ task, counts, preferences }: TaskDetailsProps) {
  const now = useNow(Boolean(task && runtimeLive(task)));

  const text = task && taskFacts(task, now, preferences);

  const facts: Record<string, ReactNode> | undefined = task &&
    text && {
      ...text,
      Created: (
        <TaskDate timestamp={task.created_at} preferences={preferences}>
          {text.Created}
        </TaskDate>
      ),
      "Latest activity": (
        <TaskDate timestamp={task.updated_at} preferences={preferences}>
          {text["Latest activity"]}
        </TaskDate>
      ),
      // Clamped so the facts below stay in view. Each task starts clamped.
      Description: (
        <ClampedText key={task.id} className="task-description">
          {task.description}
        </ClampedText>
      ),
      Changes: <ChangesFact counts={counts} />,
    };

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
