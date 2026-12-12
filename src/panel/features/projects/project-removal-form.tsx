import {
  useLayoutEffect,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import type {
  RemoveMissingDialog,
  RemoveProjectDialog,
} from "../../app/state/types.ts";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { DeletionOption } from "../tasks/controls/deletion-option.tsx";
import { TaskDeletionDetails } from "../tasks/controls/task-deletion-details.tsx";
import { useTaskDeletionPreview } from "../tasks/controls/use-task-deletion-preview.ts";
import { removeMissingProjects } from "./project-mutation.ts";

type ProjectRemovalFormProps = {
  dialog: RemoveProjectDialog | RemoveMissingDialog;
  children: ReactNode;
  note: ReactNode;
};

function removalSelection(dialog: ProjectRemovalFormProps["dialog"]) {
  if (dialog.kind === "remove-missing") return { missing: dialog.repositories };
  const { repository, missing } = dialog.project;

  return missing ? { missing: [repository] } : { repository };
}

/** Both removal flows start with approvals only. The preview binds the optional deletion to exact folders. */
export function ProjectRemovalForm({
  dialog,
  children,
  note,
}: ProjectRemovalFormProps) {
  const controller = useController();
  const { busy, scopeVersion } = useSnapshot(["busy", "scopeVersion"]);
  const [removeTasks, setRemoveTasks] = useState(false);
  const [deleteAgentTasks, setDeleteAgentTasks] = useState(false);
  const selection = removalSelection(dialog);

  const deletion = useTaskDeletionPreview(
    selection,
    deleteAgentTasks,
    removeTasks,
  );

  useLayoutEffect(() => {
    setRemoveTasks(false);
    setDeleteAgentTasks(false);
  }, [dialog]);

  function toggleTasks(checked: boolean) {
    setRemoveTasks(checked);
    if (!checked) setDeleteAgentTasks(false);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { confirmation } = deletion;

    if (
      busy ||
      dialog.scope !== scopeVersion ||
      (removeTasks && !confirmation)
    ) {
      return;
    }

    controller.run(async () => {
      const removal = {
        deleteTasks: removeTasks,
        deleteAgentTasks,
        confirmation,
      };

      const removed =
        dialog.kind === "remove-missing"
          ? await controller.submit(() =>
              removeMissingProjects(controller, dialog.repositories, removal),
            )
          : await controller.projects.manage(
              dialog.project.repository,
              undefined,
              {
                ...removal,
                missing: dialog.project.missing,
              },
            );

      if (!removed && removeTasks) deletion.reload();
    });
  }

  const label =
    dialog.kind === "remove-missing" ? "Remove missing" : "Remove project";

  const taskLabel = selection.missing
    ? "Remove with tasks"
    : "Remove project and tasks";

  return (
    <form className="remove-project-form" onSubmit={submit}>
      {children}
      <DeletionOption
        label="Also remove extension task data"
        help={
          selection.missing
            ? "Includes task history across all chats. Worktrees and branches stay. This can't be undone."
            : "Across all chats for this folder, including managed task worktrees and uncommitted files. This can't be undone."
        }
        checked={removeTasks}
        disabled={busy}
        onCheckedChange={toggleTasks}
      />
      <Presence show={removeTasks}>
        <TaskDeletionDetails
          review={deletion}
          disabled={busy}
          onIncludeSession={setDeleteAgentTasks}
        />
      </Presence>
      <p className="form-note">{note}</p>
      <FormFooter
        variant="danger"
        label={removeTasks ? taskLabel : label}
        disabled={removeTasks && !deletion.confirmation}
      />
    </form>
  );
}
