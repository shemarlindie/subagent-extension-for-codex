import { useState, type SubmitEvent } from "react";

import { useController } from "../../app/state/controller-context.tsx";
import type { WorktreeDialog } from "../../app/state/types.ts";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { confirmWorktree } from "./confirm-worktree.ts";

type WorktreeFormProps = {
  dialog: WorktreeDialog;
};

/** Confirms removing a worktree with uncommitted changes, or deleting a branch. */
function WorktreeForm({ dialog }: WorktreeFormProps) {
  const controller = useController();
  const { action, task } = dialog;
  const [confirmation, setConfirmation] = useState(dialog);
  const { warning, files = [] } = confirmation;
  const remove = action === "remove";

  const actionLabel = remove
    ? "Discard changes and remove"
    : "Delete local branch";

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    void controller.submit(async () => {
      const again = await confirmWorktree(controller, confirmation);
      if (!again) return;
      setConfirmation(again);

      return false as const;
    });
  };

  return (
    <form onSubmit={submit}>
      {warning && <p className="form-note">{warning}</p>}
      {!warning && remove && (
        <>
          <p className="form-note">
            The worktree has uncommitted changes. Removing it discards them;
            commits stay on branch <code>{task.branch}</code>.
          </p>
          <ul className="worktree-files">
            {files.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      {!remove && (
        <p className="form-note">
          Delete local branch <code>{task.branch}</code> and the commits only it
          holds? Remote branches stay. This can't be undone.
        </p>
      )}
      <FormFooter
        label={warning ? "Remove worktree" : actionLabel}
        dismissLabel="Cancel"
      />
    </form>
  );
}

export const worktreeDialog = defineDialog<"worktree">({
  title: ({ action }) =>
    action === "remove" ? "Remove worktree?" : "Delete local branch?",
  render: (dialog) => <WorktreeForm dialog={dialog} />,
});
