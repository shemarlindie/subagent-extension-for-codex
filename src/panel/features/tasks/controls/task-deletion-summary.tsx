import type { ReactNode } from "react";

import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import { TaskDeletionPath } from "./task-deletion-path.tsx";
import { deletionTotals, removalCount } from "./task-deletion.ts";

type TaskDeletionSummaryProps = {
  preview?: TaskDeletionPreview;
  reviewAction?: ReactNode;
};

export function TaskDeletionSummary({
  preview,
  reviewAction,
}: TaskDeletionSummaryProps) {
  const tasks = preview?.tasks ?? [];
  const { repositories, retained, removed } = deletionTotals(preview);

  return (
    <div className="task-deletion-summary">
      {(retained.length > 0 || repositories.size > 0) && (
        <div>
          <h3 className="task-deletion-group">Will remain</h3>
          <ul className="task-deletion-retained" aria-label="Will remain">
            {[...repositories].map(([path, symlinks]) => (
              <li key={path}>
                Project files:{" "}
                <TaskDeletionPath path={path} symlinks={symlinks} />
              </li>
            ))}
            {retained.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="task-deletion-group">Will be removed</h3>
        {preview && (
          <ul className="task-deletion-counts" aria-label="Will be removed">
            {removed.map(([count, label]) => (
              <li key={label}>
                {label === "task" && reviewAction
                  ? reviewAction
                  : removalCount(count, label)}
              </li>
            ))}
          </ul>
        )}
        {tasks.length > 0 && (
          <p className="form-note">
            Includes task history and recorded changes.
          </p>
        )}
      </div>
    </div>
  );
}
