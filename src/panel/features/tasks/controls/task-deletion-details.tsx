import { DeletionOption } from "./deletion-option.tsx";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";
import { TaskDeletionSummary } from "./task-deletion-summary.tsx";
import { TaskDeletionTargetItem } from "./task-deletion-target.tsx";
import type { useTaskDeletionPreview } from "./use-task-deletion-preview.ts";

type TaskDeletionDetailsProps = {
  review: ReturnType<typeof useTaskDeletionPreview>;
  disabled: boolean;
  onIncludeSession: (include: boolean) => void;
  single?: boolean;
};

/** Show the session choice and the exact list affected by changing it. */
export function TaskDeletionDetails({
  review,
  disabled,
  onIncludeSession,
  single,
}: TaskDeletionDetailsProps) {
  const { preview, checking, error, reload } = review;
  const session = preview?.sessionDeletion;
  const tasks = preview?.tasks ?? [];

  return (
    <>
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
        </div>
        {preview?.blocked && (
          <p className="form-note" role="status">
            {preview.blocked}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {tasks.some(
          ({ session }) => session?.tree && !sessionAlreadyRemoved(session),
        ) && (
          <p className="form-note">
            {tasks.length === 1
              ? "Delete this task and all its child sessions, including any added before deletion finishes?"
              : "Delete the selected Codex tasks and all their child sessions, including any added before deletion finishes?"}
          </p>
        )}
        <TaskDeletionSummary
          preview={preview}
          refreshDisabled={checking || disabled}
          onRefresh={reload}
        />
        {tasks.length > 0 ? (
          <ul
            className="task-deletion-targets"
            aria-label="Selected task resources"
            aria-busy={checking}
          >
            {tasks.map((task) => (
              <TaskDeletionTargetItem
                key={task.id}
                task={task}
                defaultOpen={tasks.length === 1}
              />
            ))}
          </ul>
        ) : (
          preview?.project && <p>No task records or worktrees remain.</p>
        )}
      </section>
    </>
  );
}
