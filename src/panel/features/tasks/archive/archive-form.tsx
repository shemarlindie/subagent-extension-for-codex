import type { SubmitEvent } from "react";

import { archivable } from "../../../../core/shared/tasks/archive.ts";
import { pendingWork } from "../../../../core/shared/tasks/pending-work.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { ArchiveDialog } from "../../../app/state/types.ts";
import { quote } from "../../../app/state/undo-history.ts";
import { defineDialog } from "../../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../../shared/forms/form-footer.tsx";
import { PendingWorkSummary } from "../controls/pending-work-summary.tsx";

/**
 * Lists the pending work that stops before the tasks are archived, and
 * archives them once the user confirms. The steps follow the listed tasks as
 * they change, so work that ends while the dialog is open leaves the list.
 */
function ArchiveForm({ dialog }: { dialog: ArchiveDialog }) {
  const controller = useController();
  const listed = useSnapshot((state) => state.tasks);

  const tasks = dialog.tasks.map(
    (task) => listed.find((t) => t.id === task.id) ?? task,
  );

  const single = tasks.length === 1 ? tasks[0] : undefined;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    controller.run(() =>
      controller.submit(async () => {
        const { failure } = await controller.taskActions.archive.setArchived(
          tasks,
          true,
          true,
        );

        if (failure) throw failure.error;
      }),
    );
  }

  return (
    <form onSubmit={submit}>
      {tasks.every(archivable) ? (
        <p className="form-note">Nothing needs to stop now.</p>
      ) : (
        <>
          <PendingWorkSummary
            lead={
              single
                ? `Archiving ${quote(single.title)} also does the following:`
                : "Archiving these tasks also does the following:"
            }
            work={tasks.map(pendingWork)}
          />
          <p className="form-note">
            Undo unarchives {single ? "the task" : "the tasks"} but doesn't
            restore these.
          </p>
        </>
      )}
      <FormFooter
        variant="danger"
        label={single ? "Stop and archive" : `Stop and archive ${tasks.length}`}
      />
    </form>
  );
}

export const archiveDialog = defineDialog<"archive">({
  title: ({ tasks }) =>
    tasks.length === 1
      ? "Stop and archive task?"
      : `Stop and archive ${tasks.length} tasks?`,
  render: (dialog) => <ArchiveForm dialog={dialog} />,
  // The archived tasks' rows and menus leave, so focus stays in the task list.
  restoreFocus: () => document.getElementById("scope"),
});
