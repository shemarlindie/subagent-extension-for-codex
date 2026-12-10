import type { TaskPin } from "../../../../core/shared/tasks/pins.ts";
import type { Task } from "../../../app/state/types.ts";

/** Whether the user pinned the task. */
export const isPinned = (task: Task) => task.pin_position !== undefined;

/** The pinned tasks among `tasks`, in the Pinned group's order. */
export const pinnedTasks = (tasks: Task[]) =>
  tasks
    .filter(isPinned)
    .sort((a, b) => (a.pin_position ?? 0) - (b.pin_position ?? 0));

/**
 * Pin changes that put the tasks in `ids` back where they were in `order`,
 * the pinned task IDs before a change. Each goes before the task that
 * followed it, which the changes put back first.
 */
export function restorePins(order: string[], ids: string[]): TaskPin[] {
  return order
    .flatMap((task_id, index) =>
      ids.includes(task_id)
        ? [{ task_id, pinned: true, before: order[index + 1] }]
        : [],
    )
    .reverse();
}
