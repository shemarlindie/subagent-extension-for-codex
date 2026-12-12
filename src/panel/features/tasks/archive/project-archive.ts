import { projectKey } from "../../../../core/shared/projects/project-key.ts";
import { archivable } from "../../../../core/shared/tasks/archive.ts";
import type { Controller } from "../../../app/state/controller.ts";
import { projectTaskArgs } from "../../../app/state/task-list-read.ts";
import type { Snapshot, Task, TaskList } from "../../../app/state/types.ts";

/** One checkout's archive, or the archive for checkouts without a registration. */
export async function readArchivedTasks(
  controller: Controller,
  repository?: string,
) {
  const { tasks } = await controller.tool<TaskList>("app_list_tasks", {
    conversation_id: null,
    ...(repository ? { repository } : { unregistered: true }),
    archived: "only",
    read_completed: "all",
  });

  return tasks.sort((a, b) =>
    (b.archived_at ?? "").localeCompare(a.archived_at ?? ""),
  );
}

/**
 * Archives a project's completed tasks, or all its tasks, from its header menu
 * in the task list. It acts on every task of the project in the panel's scope,
 * whatever the search or filter shows, reading first the read completed tasks
 * the list left out. Archiving all asks first when a task has pending work.
 */
export function projectArchive(
  controller: Controller,
  { tasks, readCompleted }: Pick<Snapshot, "tasks" | "readCompleted">,
  repository: string,
) {
  const unloaded = readCompleted?.[repository] ?? 0;

  const inProject = (tasks: Task[]) =>
    tasks.filter(
      (task) => projectKey(task) === repository && !task.archived_at,
    );

  const listed = inProject(tasks);

  const completed = (tasks: Task[]) =>
    tasks.filter((task) => task.status === "completed" && archivable(task));

  const archive = async (pick: (tasks: Task[]) => Task[]) => {
    const candidates = unloaded
      ? (
          await controller.tool<TaskList>(
            "app_list_tasks",
            projectTaskArgs(controller.getSnapshot(), repository),
          )
        ).tasks
      : tasks;

    const { failure } = await controller.taskActions.archive.archive(
      pick(inProject(candidates)),
    );

    if (failure) throw failure.error;
  };

  return [
    {
      id: "archive-completed",
      label: "Archive completed",
      disabled: !completed(listed).length && !unloaded,
      run: () => archive(completed),
    },
    {
      id: "archive-all",
      label: "Archive all",
      disabled: !listed.length && !unloaded,
      run: () => archive((tasks) => tasks),
    },
  ];
}
