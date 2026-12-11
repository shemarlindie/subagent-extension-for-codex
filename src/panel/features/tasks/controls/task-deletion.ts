import { taskDeletionPreviewSchema } from "../../../../core/shared/tasks/deletion-contract.generated.ts";
import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import type { Controller } from "../../../app/state/controller.ts";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";

/** Tasks by ID, or every task of a project. */
export type DeletionSelection = string[] | { repository: string };

type Tools = Pick<Controller, "tool">;

/** Reads exactly what deleting the selection removes, with its confirmation. */
export async function readDeletionPreview(
  controller: Tools,
  selection: DeletionSelection,
  includeSession: boolean,
): Promise<TaskDeletionPreview> {
  const result = await controller.tool<unknown>("app_preview_task_deletion", {
    ...(Array.isArray(selection) ? { task_ids: selection } : selection),
    delete_agent_task: includeSession,
  });

  const parsed = taskDeletionPreviewSchema.safeParse(result);

  if (!parsed.success) {
    throw new Error(
      "The removal list could not be verified. Refresh it before deleting.",
    );
  }

  return parsed.data;
}

/** Deletes the tasks a preview listed, under that preview's confirmation. */
export const deleteTasks = (
  controller: Tools,
  ids: string[],
  includeSession: boolean,
  confirmation: string,
) =>
  controller.tool("app_delete_tasks", {
    task_ids: ids,
    delete_agent_task: includeSession,
    confirmation,
  });

/** Totals of what a removal deletes and keeps. */
export function deletionTotals(preview: TaskDeletionPreview | undefined) {
  const tasks = preview?.tasks ?? [];
  const project = preview?.project;

  const repositories = new Map(
    tasks.map((task) => [task.repository, task.repositorySymlinks]),
  );

  if (project && !repositories.has(project)) {
    repositories.set(project, undefined);
  }

  const pendingSessions = tasks.flatMap(({ session }) =>
    session && !sessionAlreadyRemoved(session) ? [session] : [],
  );

  const counts: [number, string][] = [
    [project ? 1 : 0, "project registration"],
    [tasks.length, "task"],
    [tasks.filter((task) => task.worktree).length, "worktree"],
    [tasks.filter((task) => task.branch).length, "branch"],
    [
      pendingSessions.filter((session) => !session.tree).length,
      "provider session",
    ],
    [pendingSessions.filter((session) => session.tree).length, "session tree"],
  ];

  return {
    /** Project folders, which always stay. */
    repositories,
    retainedSessions: tasks.filter(
      (task) => !task.session && task.sessionRecorded !== false,
    ).length,
    removed: counts
      .filter(([count]) => count > 0)
      .map(([count, label]) => {
        const plural = label === "branch" ? "branches" : `${label}s`;

        return `${count} ${count === 1 ? label : plural}`;
      }),
  };
}
