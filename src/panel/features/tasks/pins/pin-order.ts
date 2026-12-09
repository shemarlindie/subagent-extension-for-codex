import type { Task } from "../../../app/state/types.ts";

/** Whether the user pinned the task. */
export const isPinned = (task: Task) => task.pin_position !== undefined;

/** The pinned tasks among `tasks`, in the Pinned group's order. */
export const pinnedTasks = (tasks: Task[]) =>
  tasks
    .filter(isPinned)
    .sort((a, b) => (a.pin_position ?? 0) - (b.pin_position ?? 0));

/**
 * Places for `count` new pins above the pinned tasks in `pinned`, in the
 * order given, so the newest pins come first.
 */
export function topPositions(pinned: Task[], count: number) {
  const first = Math.min(0, ...pinned.map((task) => task.pin_position ?? 0));

  return Array.from({ length: count }, (_, index) => first - count + index);
}

/**
 * The place that puts a pinned task at `index` among the others in `order`,
 * the Pinned group as shown without it. A place between two neighbours keeps
 * a move to one changed task.
 */
export function positionAt(order: Task[], index: number) {
  const before = order[index - 1]?.pin_position;
  const after = order[index]?.pin_position;

  if (before === undefined) return after === undefined ? 0 : after - 1;
  if (after === undefined) return before + 1;

  return (before + after) / 2;
}
