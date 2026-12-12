import { useSnapshot } from "../../app/state/controller-context.tsx";
import type { RemoveProjectDialog } from "../../app/state/types.ts";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { ProjectRemovalForm } from "./project-removal-form.tsx";
import { projectApproved } from "./selectors.ts";

type RemoveProjectFormProps = { dialog: RemoveProjectDialog };

function RemoveProjectForm({ dialog }: RemoveProjectFormProps) {
  const projects = useSnapshot((state) => state.projects);
  const { project } = dialog;

  const hasWorktrees = projects.some(
    (row) => row.inherited && row.project === project.repository,
  );

  const hasMain = projects.some(
    (row) =>
      row.kind === "repository" &&
      row.repository === project.project &&
      !row.missing,
  );

  const hasParentApproval = projectApproved(
    projects.filter(
      (item) =>
        item.kind === "parent" && item.repository !== project.repository,
    ),
    project.repository,
  );

  return (
    <ProjectRemovalForm
      dialog={dialog}
      note={
        <>
          {hasWorktrees &&
            "Linked worktrees lose inherited access. Their folders, branches and tasks stay. "}
          {hasMain &&
            "This worktree can still inherit access from the main checkout. "}
          {hasParentApproval &&
            "An approved parent folder may still allow tasks here. "}
          Starting a task may add this project again.{" "}
          {project.kind === "parent" &&
            "To prevent this parent approval from returning on restart, remove it from service configuration too."}
        </>
      }
    >
      <p className="remove-project-name">
        <strong>{project.name ?? project.repository}</strong>
      </p>
      <code className="managed-project-path">{project.repository}</code>
      <p className="form-note">
        By default, only the saved approval is removed. Your folder, task data
        and provider sessions stay.
      </p>
    </ProjectRemovalForm>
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
