import { taskDeletionPreviewSchema } from "../../../../core/shared/tasks/deletion-contract.generated.ts";
import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import type { Controller } from "../../../app/state/controller.ts";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";

/** Tasks by ID, or every task of a project. */
export type DeletionSelection =
  string[] | { repository: string } | { missing: string[] };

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

function plural(label: string) {
  return label + (label.toLowerCase() === "branch" ? "es" : "s");
}

function kept(count: number, label: string) {
  if (!count) return [];

  return [count === 1 ? label : `${plural(label)} (${count.toLocaleString()})`];
}

/** Keep exact counts in removal summaries and actions. */
export function removalCount(count: number, label: string) {
  return `${count.toLocaleString()} ${count === 1 ? label : plural(label)}`;
}

export function changedFilesLabel(count: number, untracked = 0) {
  const files = removalCount(count, "changed file");

  return untracked
    ? `${files} (${untracked.toLocaleString()} untracked)`
    : files;
}

/** Totals of what a removal deletes and keeps. */
export function deletionTotals(preview: TaskDeletionPreview | undefined) {
  const tasks = preview?.tasks ?? [];
  const project = preview?.project;

  const repositories = new Map(
    (preview?.missing ? [] : tasks).map((task) => [
      task.repository,
      task.repositorySymlinks,
    ]),
  );

  if (project && !repositories.has(project)) {
    repositories.set(project, undefined);
  }

  const pendingSessions = tasks.flatMap(({ session }) =>
    session && !sessionAlreadyRemoved(session) ? [session] : [],
  );

  const counts: [number, string][] = [
    [preview?.missing?.length ?? (project ? 1 : 0), "project approval"],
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
    retained: [
      ...kept(
        tasks.filter((task) => task.retainedWorktree?.worktree).length,
        "Worktree",
      ),
      ...kept(
        tasks.filter((task) => task.retainedWorktree?.branch).length,
        "Branch",
      ),
      ...kept(
        tasks.filter((task) => !task.session && task.sessionRecorded !== false)
          .length,
        "Provider session",
      ),
    ],
    removed: counts.filter(([count]) => count > 0),
  };
}
