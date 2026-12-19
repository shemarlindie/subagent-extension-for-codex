import type { SubmitEvent } from "react";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { ArchiveDialog } from "../../../app/state/types.ts";
import { defineDialog } from "../../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../../shared/forms/form-footer.tsx";
import { PendingWorkSummary } from "../controls/pending-work-summary.tsx";
import { archiveReview } from "./archive-review.ts";

/** Confirm stopping pending work before archiving the selected tasks. */
function ArchiveForm({ dialog }: { dialog: ArchiveDialog }) {
  const controller = useController();
  const listed = useSnapshot((state) => state.tasks);

  const { label, empty, pending, submit } = archiveReview(
    controller,
    dialog,
    listed,
  );

  function confirm(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    controller.run(submit);
  }

  return (
    <form onSubmit={confirm}>
      {!pending ? (
        <p className="form-note">{empty}</p>
      ) : (
        <>
          <PendingWorkSummary lead={pending.lead} work={pending.work} />
          <p className="form-note">{pending.help}</p>
        </>
      )}
      <FormFooter variant="danger" label={label} />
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
