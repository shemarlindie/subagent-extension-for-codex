import { useLayoutEffect, useState, type SubmitEvent } from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import type { RemoveProjectDialog } from "../../app/state/types.ts";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { DeletionOption } from "../tasks/controls/deletion-option.tsx";
import { TaskDeletionDetails } from "../tasks/controls/task-deletion-details.tsx";
import { useTaskDeletionPreview } from "../tasks/controls/use-task-deletion-preview.ts";
import { projectApproved } from "./selectors.ts";

type RemoveProjectFormProps = {
  dialog: RemoveProjectDialog;
};

function RemoveProjectForm({ dialog }: RemoveProjectFormProps) {
  const controller = useController();

  const { projects, busy, scopeVersion } = useSnapshot([
    "projects",
    "busy",
    "scopeVersion",
  ]);

  // A reopened confirmation always starts with task records retained.
  const [removeTasks, setRemoveTasks] = useState(false);
  const [deleteAgentTasks, setDeleteAgentTasks] = useState(false);
  const { project } = dialog;

  const deletion = useTaskDeletionPreview(
    { repository: project.repository },
    deleteAgentTasks,
    removeTasks,
  );

  const hasWorktrees = projects.some(
    (row) => row.inherited && row.project === project.repository,
  );

  const hasMain = projects.some(
    (row) =>
      row.kind === "repository" &&
      row.repository === project.project &&
      !row.missing,
  );

  const hasParentRegistration = projectApproved(
    projects.filter(
      (item) =>
        item.kind === "parent" && item.repository !== project.repository,
    ),
    project.repository,
  );

  useLayoutEffect(() => {
    setRemoveTasks(false);
    setDeleteAgentTasks(false);
  }, [dialog]);

  const toggleRemoveTasks = (checked: boolean) => {
    setRemoveTasks(checked);
    if (!checked) setDeleteAgentTasks(false);
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (
      !busy &&
      dialog.scope === scopeVersion &&
      (!removeTasks || deletion.confirmation)
    ) {
      controller.run(async () => {
        const removed = await controller.projects.manage(
          project.repository,
          undefined,
          {
            deleteTasks: removeTasks,
            deleteAgentTasks,
            confirmation: deletion.confirmation,
          },
        );

        if (!removed && removeTasks) deletion.reload();
      });
    }
  };

  return (
    <form className="remove-project-form" onSubmit={submit}>
      <p className="remove-project-name">
        <strong>{project.name ?? project.repository}</strong>
      </p>
      {!removeTasks && (
        <>
          <code className="managed-project-path">{project.repository}</code>
          <p className="form-note">
            Removes the saved registration. Your folder, task data and provider
            sessions stay.
          </p>
        </>
      )}
      <DeletionOption
        label="Also remove extension task data"
        help="Across all chats for this folder, including managed task worktrees and uncommitted files. This can't be undone."
        checked={removeTasks}
        disabled={busy}
        onCheckedChange={toggleRemoveTasks}
      />
      {removeTasks && (
        <TaskDeletionDetails
          review={deletion}
          disabled={busy}
          onIncludeSession={setDeleteAgentTasks}
        />
      )}
      <p className="form-note">
        {hasWorktrees &&
          "Linked worktrees lose inherited access. Their folders, branches and tasks stay. "}
        {hasMain &&
          "This worktree can still inherit access from the main checkout. "}
        {hasParentRegistration &&
          "This project may still be registered through an approved parent folder. "}
        Starting a task may automatically register it again.{" "}
        {project.kind === "parent" &&
          "To prevent this parent approval from returning on restart, remove it from service configuration too."}
      </p>
      <FormFooter
        variant="danger"
        label={removeTasks ? "Remove project and tasks" : "Remove project"}
        disabled={removeTasks && !deletion.confirmation}
      />
    </form>
  );
}

export const removeProjectDialog = defineDialog<"remove-project">({
  title: () => "Remove project?",
  render: (dialog) => <RemoveProjectForm dialog={dialog} />,
  trigger: ({ project }) =>
    document.getElementById(
      `project-actions-${encodeURIComponent(project.repository)}`,
    ),
  restoreFocus: () => document.getElementById("project-add"),
});
