import { useState, type SubmitEvent } from "react";

import { useController } from "../../app/state/controller-context.tsx";
import type { WorktreeDialog } from "../../app/state/types.ts";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import type { WorktreeRemoval } from "./types.ts";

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
      if (remove) {
        const result = await controller.tool<WorktreeRemoval>(
          "app_remove_worktree",
          {
            task_id: task.id,
            force: !warning,
            crash_turn: confirmation.crashTurn,
            changes_version: confirmation.changesVersion,
          },
        );

        if (result.status !== "removed") {
          setConfirmation({
            ...dialog,
            ...(result.status === "confirmation_required"
              ? { warning: result.warning, crashTurn: result.crash_turn }
              : {
                  warning: undefined,
                  files: result.files,
                  crashTurn: confirmation.crashTurn,
                  changesVersion: result.changes_version,
                }),
          });

          return false as const;
        }
      } else {
        await controller.tool("app_delete_branch", { task_id: task.id });
      }

      await controller.changes.loadChanges();
      await controller.changes.loadCounts();

      return;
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
