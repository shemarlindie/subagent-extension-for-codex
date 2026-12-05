import type { SubmitEvent } from "react";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { DeleteDialog } from "../../../app/state/types.ts";
import { defineDialog } from "../../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../../shared/forms/form-footer.tsx";
import { usePersistedDialogField } from "../../../shared/forms/use-persisted-dialog-form.ts";
import { TaskDeletionDetails } from "./task-deletion-details.tsx";
import { useTaskRemoval } from "./use-task-deletion-preview.ts";

/** Confirms deleting a task, with a choice to delete the provider's session too. */
function DeleteTaskForm({ dialog }: { dialog: DeleteDialog }) {
  const controller = useController();
  const { task } = dialog;

  const busy = useSnapshot((state) => state.busy);

  const [includeSession, setIncludeSession] = usePersistedDialogField(
    "delete",
    "deleteAgentTask",
    false,
  );

  const deletion = useTaskRemoval([task.id], includeSession);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    controller.run(() =>
      controller.submit(deletion.remove, false, () =>
        controller.selection.back(),
      ),
    );
  }

  return (
    <form onSubmit={submit}>
      <p className="form-note">
        Delete this task and the resources listed below? This can't be undone.
      </p>
      <TaskDeletionDetails
        single
        review={deletion}
        disabled={busy}
        onIncludeSession={setIncludeSession}
      />
      <FormFooter
        variant="danger"
        label="Delete task"
        dismissLabel="Cancel"
        disabled={!deletion.confirmation}
      />
    </form>
  );
}

export const deleteTaskDialog = defineDialog<"delete">({
  title: () => "Delete task?",
  render: (dialog) => <DeleteTaskForm dialog={dialog} />,
  restoreFocus: () => document.getElementById("task-menu"),
});
