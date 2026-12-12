import { useSnapshot } from "../../app/state/controller-context.tsx";
import type { RemoveProjectDialog } from "../../app/state/types.ts";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { ProjectRemovalForm } from "./project-removal-form.tsx";
import {
  projectApproved,
  projectDisplayName,
  worktreeCount,
} from "./selectors.ts";

type RemoveProjectFormProps = { dialog: RemoveProjectDialog };

function RemoveProjectForm({ dialog }: RemoveProjectFormProps) {
  const { projects, autoRegisterChat } = useSnapshot([
    "projects",
    "autoRegisterChat",
  ]);

  const { project } = dialog;

  const links = projects.filter(
    (row) => row.inherited && row.project === project.repository,
  );

  const main = projects.find(
    (row) =>
      row.kind === "repository" &&
      row.repository === project.project &&
      !row.missing,
  );

  const parent = projects.find(
    (row) =>
      row.kind === "parent" &&
      !row.missing &&
      row.repository !== project.repository &&
      projectApproved([row], project.repository),
  );

  const source = main ?? parent;

  const auto =
    autoRegisterChat &&
    !project.missing &&
    project.kind === "repository" &&
    !source &&
    (project.git === "ready" || project.git === "no_commits");

  return (
    <ProjectRemovalForm dialog={dialog} title="Remove project?">
      <p className="remove-project-name">
        <strong>{projectDisplayName(project)}</strong>
        <code className="managed-project-path">{project.repository}</code>
      </p>
      <p>By default, only the saved approval is removed.</p>
      {links.length > 0 && (
        <Notice
          tone="info"
          message={`${worktreeCount(links.length)} will lose inherited access. Worktree files, branches and tasks stay.`}
        />
      )}
      {source && !project.missing && (
        <Notice
          tone="info"
          message={
            main
              ? "This worktree can still inherit access from the main checkout."
              : "Tasks can still run here through the approved parent folder."
          }
          metadata={<code>{source.repository}</code>}
        />
      )}
      {auto && (
        <Notice
          tone="info"
          message="“Automatically add chat projects” is on. Starting a task from chat can add this project back."
        />
      )}
      {project.kind === "parent" && (
        <Notice
          tone="info"
          message="Remove this parent folder from the service configuration to keep it from returning on restart."
        />
      )}
    </ProjectRemovalForm>
  );
}

export const removeProjectDialog = defineDialog<"remove-project">({
  title: () => null,
  render: (dialog) => <RemoveProjectForm dialog={dialog} />,
  trigger: ({ project }) =>
    document.getElementById(
      `project-actions-${encodeURIComponent(project.repository)}`,
    ),
  restoreFocus: () => document.getElementById("project-add"),
});
