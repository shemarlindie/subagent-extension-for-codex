import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";
import { TaskDeletionSummary } from "./task-deletion-summary.tsx";
import { TaskDeletionTargetItem } from "./task-deletion-target.tsx";

type TaskDeletionDetailsProps = {
  preview?: TaskDeletionPreview;
  error?: string;
  checking: boolean;
  disabled: boolean;
  onRefresh: () => void;
};

/** Previews the resources removed or retained when deleting tasks. */
export function TaskDeletionDetails({
  preview,
  checking,
  error,
  disabled,
  onRefresh,
}: TaskDeletionDetailsProps) {
  return (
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
      {preview?.tasks.some(
        ({ session }) => session?.tree && !sessionAlreadyRemoved(session),
      ) && (
        <p className="form-note">
          {preview.tasks.length === 1
            ? "Delete this task and all its child sessions, including any added before deletion finishes?"
            : "Delete the selected Codex tasks and all their child sessions, including any added before deletion finishes?"}
        </p>
      )}
      <TaskDeletionSummary
        preview={preview}
        refreshDisabled={checking || disabled}
        onRefresh={onRefresh}
      />
      {preview && preview.tasks.length > 0 && (
        <ul
          className="task-deletion-targets"
          aria-label="Selected task resources"
          aria-busy={checking}
        >
          {preview.tasks.map((task) => (
            <TaskDeletionTargetItem
              key={task.id}
              task={task}
              defaultOpen={preview.tasks.length === 1}
            />
          ))}
        </ul>
      )}
      {preview?.project && preview.tasks.length === 0 && (
        <p>No task records or worktrees remain.</p>
      )}
    </section>
  );
}
