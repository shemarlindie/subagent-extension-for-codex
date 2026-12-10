import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import { IconButton } from "../../../shared/components/button/icon-button.tsx";
import { TaskDeletionPath } from "./task-deletion-path.tsx";
import { deletionTotals } from "./task-deletion.ts";

type TaskDeletionSummaryProps = {
  preview?: TaskDeletionPreview;
  refreshDisabled: boolean;
  onRefresh: () => void;
};

export function TaskDeletionSummary({
  preview,
  refreshDisabled,
  onRefresh,
}: TaskDeletionSummaryProps) {
  const tasks = preview?.tasks ?? [];
  const { repositories, retainedSessions, removed } = deletionTotals(preview);

  return (
    <div className="task-deletion-summary">
      {repositories.size > 0 && (
        <div>
          <h3 className="task-deletion-group">Will remain</h3>
          <ul className="task-deletion-retained" aria-label="Will remain">
            {[...repositories].map(([path, symlinks]) => (
              <li key={path}>
                Project files:{" "}
                <TaskDeletionPath path={path} symlinks={symlinks} />
              </li>
            ))}
            {retainedSessions > 0 && (
              <li>
                {retainedSessions === 1
                  ? "Provider session"
                  : `Provider sessions (${retainedSessions})`}
              </li>
            )}
          </ul>
        </div>
      )}
      <div className="task-deletion-removal">
        <div>
          <h3 className="task-deletion-group">Will be removed</h3>
          {preview && (
            <ul className="task-deletion-counts" aria-label="Will be removed">
              {removed.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          {tasks.length > 0 && (
            <p className="form-note">
              Includes task history and recorded changes.
            </p>
          )}
        </div>
        <IconButton
          label="Refresh removal list"
          icon="refresh"
          size={14}
          className="toolbar-icon-button"
          disabled={refreshDisabled}
          onClick={onRefresh}
        />
      </div>
    </div>
  );
}
