import { useState } from "react";

import { Button } from "../../../shared/components/button/button.tsx";
import { TaskDeletionDetails } from "../controls/task-deletion-details.tsx";
import { useTaskRemoval } from "../controls/use-task-deletion-preview.ts";

type ArchiveDeleteConfirmProps = {
  taskIds: string[];
  pending: boolean;
  onCancel: () => void;
  onConfirm: (remove: () => Promise<void>) => void;
};

/** Confirms deleting archived tasks, with a choice to delete their provider sessions too. */
export function ArchiveDeleteConfirm({
  taskIds,
  pending,
  onCancel,
  onConfirm,
}: ArchiveDeleteConfirmProps) {
  const [deleteAgentTasks, setDeleteAgentTasks] = useState(false);
  const count = taskIds.length;
  const deletion = useTaskRemoval(taskIds, deleteAgentTasks);

  const what = count === 1 ? "this task" : `these ${count} tasks`;

  return (
    <div
      className="archive-delete-confirm"
      role="group"
      aria-label="Confirm deletion"
    >
      <p className="form-note">
        Delete {what} and the resources listed below? This can't be undone.
      </p>
      <TaskDeletionDetails
        review={deletion}
        disabled={pending}
        onIncludeSession={setDeleteAgentTasks}
      />
      <div className="archive-delete-actions">
        <Button disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending || !deletion.confirmation}
          onClick={() => onConfirm(deletion.remove)}
        >
          {count === 1 ? "Delete task" : `Delete ${count} tasks`}
        </Button>
      </div>
    </div>
  );
}
