import type { Controller } from "../../app/state/controller.ts";
import type {
  Project,
  RemoveMissingDialog,
  RemoveProjectDialog,
  Snapshot,
} from "../../app/state/types.ts";
import { removalCount } from "../tasks/controls/task-deletion.ts";
import {
  removeMissingProjects,
  type ProjectRemoval,
} from "./project-mutation.ts";
import { projectApproved } from "./selectors.ts";

export type RemovalDialog = RemoveProjectDialog | RemoveMissingDialog;

export const INLINE_LIMIT = 5;

export function removalSelection(dialog: RemovalDialog) {
  if (dialog.kind === "remove-missing") return { missing: dialog.repositories };
  const { repository, missing } = dialog.project;

  return missing ? { missing: [repository] } : { repository };
}

/** The scope of the optional data removal, independent of the approval itself. */
export function removeTasksOption(
  selection: ReturnType<typeof removalSelection>,
) {
  return {
    label: "Also remove extension task data",
    help: selection.missing
      ? "Includes task history across all chats. Worktrees and branches stay. This can't be undone."
      : "Across all chats for this folder, including isolated worktrees and their local branches. This can't be undone.",
  };
}

export function removalLabel(folders: number, tasks: number) {
  const project = folders > 1 ? removalCount(folders, "project") : "project";

  return tasks
    ? `Remove ${project} and ${removalCount(tasks, "task")}`
    : `Remove ${project}`;
}

/** Which other approvals and automatic registration rules survive removal. */
export function removalAccess(
  project: Project,
  {
    projects,
    autoRegisterChat,
  }: Pick<Snapshot, "projects" | "autoRegisterChat">,
) {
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

  return { links, main, source, auto };
}

/** Submit only the folders shown in this dialog, including the missing-folder recheck. */
export function submitRemoval(
  controller: Controller,
  dialog: RemovalDialog,
  removal: ProjectRemoval,
) {
  return dialog.kind === "remove-missing"
    ? controller.submit(() =>
        removeMissingProjects(controller, dialog.repositories, removal),
      )
    : controller.projects.manage(dialog.project.repository, undefined, {
        ...removal,
        missing: dialog.project.missing,
      });
}
