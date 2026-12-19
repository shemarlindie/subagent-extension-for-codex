import { archivable } from "../../../../core/shared/tasks/archive.ts";
import { pendingWork } from "../../../../core/shared/tasks/pending-work.ts";
import type { Controller } from "../../../app/state/controller.ts";
import type { ArchiveDialog, Task } from "../../../app/state/types.ts";
import { quote } from "../../../app/state/undo-history.ts";

/** Follow the listed tasks as work finishes while the confirmation is open. */
export function archiveReview(
  controller: Controller,
  dialog: ArchiveDialog,
  listed: Task[],
) {
  const tasks = dialog.tasks.map(
    (task) => listed.find((t) => t.id === task.id) ?? task,
  );

  const single = tasks.length === 1 ? tasks[0] : undefined;

  return {
    label: single ? "Stop and archive" : `Stop and archive ${tasks.length}`,
    empty: "Nothing needs to stop now.",
    pending: tasks.every(archivable)
      ? undefined
      : {
          lead: single
            ? `Archiving ${quote(single.title)} also does the following:`
            : "Archiving these tasks also does the following:",
          work: tasks.map(pendingWork),
          help: `Undo unarchives ${single ? "the task" : "the tasks"} but doesn't restore these.`,
        },
    submit: () =>
      controller.submit(async () => {
        const { failure } = await controller.taskActions.archive.setArchived(
          tasks,
          true,
          true,
        );

        if (failure) throw failure.error;
      }),
  };
}
