import { Menu } from "@base-ui/react/menu";

import { archivable } from "../../../../core/shared/tasks/archive.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { projectTaskArgs } from "../../../app/state/task-list-read.ts";
import type { Task, TaskList } from "../../../app/state/types.ts";

type ProjectArchiveItemsProps = { repository: string };

/**
 * Archives a project's completed tasks, or all its tasks, from its header menu
 * in the task list. It acts on every task of the project in the panel's scope,
 * whatever the search or filter shows, reading first the read completed tasks
 * the list left out. Archiving all asks first when a task has pending work.
 */
export function ProjectArchiveItems({ repository }: ProjectArchiveItemsProps) {
  const controller = useController();

  const { tasks, readCompleted } = useSnapshot(["tasks", "readCompleted"]);

  const unloaded = readCompleted?.[repository] ?? 0;

  const inProject = (tasks: Task[]) =>
    tasks.filter((task) => task.repository === repository && !task.archived_at);

  const listed = inProject(tasks);

  const completed = (tasks: Task[]) =>
    tasks.filter((task) => task.status === "completed" && archivable(task));

  const archive = (pick: (tasks: Task[]) => Task[]) =>
    controller.run(async () => {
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
    });

  return (
    <>
      <Menu.Item
        data-action="archive-completed"
        disabled={!completed(listed).length && !unloaded}
        onClick={() => archive(completed)}
      >
        Archive completed
      </Menu.Item>
      <Menu.Item
        data-action="archive-all"
        disabled={!listed.length && !unloaded}
        onClick={() => archive((tasks) => tasks)}
      >
        Archive all
      </Menu.Item>
    </>
  );
}
