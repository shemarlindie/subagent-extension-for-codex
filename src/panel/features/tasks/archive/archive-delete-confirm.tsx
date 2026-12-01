import { useState } from "react";

import { Button } from "../../../shared/components/button/button.tsx";
import { AgentTaskDeletionOption } from "../controls/agent-task-deletion-option.tsx";
import { TaskDeletionDetails } from "../controls/task-deletion-details.tsx";
import { useTaskDeletionPreview } from "../controls/use-task-deletion-preview.ts";

type ArchiveDeleteConfirmProps = {
  taskIds: string[];
  pending: boolean;
  onCancel: () => void;
  onConfirm: (
    deleteAgentTasks: boolean,
    confirmation: string,
    reload: () => void,
  ) => void;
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
  const deletion = useTaskDeletionPreview(taskIds, deleteAgentTasks);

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
      <AgentTaskDeletionOption
        id="archive-delete-agent"
        label="Also delete the agent tasks"
        checked={deleteAgentTasks}
        busy={pending}
        sessionDeletion={deletion.preview?.sessionDeletion}
        onCheckedChange={setDeleteAgentTasks}
      />
      <TaskDeletionDetails
        preview={deletion.preview}
        checking={deletion.checking}
        error={deletion.error}
        disabled={pending}
        onRefresh={deletion.reload}
      />
      <div className="archive-delete-actions">
        <Button disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending || deletion.checking || !deletion.confirmation}
          onClick={() =>
            deletion.confirmation &&
            onConfirm(deleteAgentTasks, deletion.confirmation, deletion.reload)
          }
        >
          {count === 1 ? "Delete task" : `Delete ${count} tasks`}
        </Button>
      </div>
    </div>
  );
}
