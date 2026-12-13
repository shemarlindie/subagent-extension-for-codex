import type { ReactNode } from "react";

import { useSnapshot } from "../../../app/state/controller-context.tsx";
import { IconButton } from "../../../shared/components/button/icon-button.tsx";
import { DeletionOption } from "./deletion-option.tsx";
import { PendingWorkSummary } from "./pending-work-summary.tsx";
import { TaskDeletionSummary } from "./task-deletion-summary.tsx";
import { TaskDeletionTargetItem } from "./task-deletion-target.tsx";
import { deletionWarnings } from "./task-deletion.ts";
import type { useTaskDeletionPreview } from "./use-task-deletion-preview.ts";

type TaskDeletionDetailsProps = {
  review: ReturnType<typeof useTaskDeletionPreview>;
  disabled: boolean;
  onIncludeSession: (include: boolean) => void;
  single?: boolean;
  reviewAction?: ReactNode;
};

/** Show the session choice and the exact list affected by changing it. */
export function TaskDeletionDetails({
  review,
  disabled,
  onIncludeSession,
  single,
  reviewAction,
}: TaskDeletionDetailsProps) {
  const { preview, checking, error, reload } = review;
  const session = preview?.sessionDeletion;
  const listed = useSnapshot((state) => state.tasks);

  const { work, lead, treeWarning } = deletionWarnings(preview, listed);

  return (
    <div className="task-deletion-review">
      <DeletionOption
        label={
          single ? "Also delete the agent task" : "Also delete the agent tasks"
        }
        help={
          session
            ? (session.message ?? "Includes any remaining provider sessions.")
            : "Checking session files…"
        }
        checked={review.includeSession}
        disabled={disabled || (!session?.available && !review.includeSession)}
        onCheckedChange={onIncludeSession}
      />
      <section className="task-deletion-details" aria-label="Removal details">
        <div className="task-deletion-heading">
          <strong>Removal details</strong>
          <span className="form-note" role="status">
            {checking ? "Checking…" : ""}
          </span>
          <IconButton
            label="Refresh removal list"
            icon="refresh"
            size={14}
            className="toolbar-icon-button"
            disabled={checking || disabled}
            onClick={reload}
          />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <PendingWorkSummary lead={lead} work={work} />
        {treeWarning && <p className="form-note">{treeWarning}</p>}
        <TaskDeletionSummary preview={preview} reviewAction={reviewAction} />
        {!reviewAction && <TaskDeletionList review={review} />}
      </section>
    </div>
  );
}

function TaskDeletionList({
  review,
}: Pick<TaskDeletionDetailsProps, "review">) {
  const { preview, checking } = review;
  if (!preview) return null;
  const { tasks, missing } = preview;
  if (!tasks.length) return <p>No task records or worktrees remain.</p>;

  return (
    <ul
      className="task-deletion-targets"
      aria-label="Selected task resources"
      aria-busy={checking}
    >
      {tasks.map((task) => (
        <li key={task.id}>
          <TaskDeletionTargetItem
            task={task}
            showRepository={(missing?.length ?? 0) > 1}
            defaultOpen={tasks.length === 1}
          />
        </li>
      ))}
    </ul>
  );
}
