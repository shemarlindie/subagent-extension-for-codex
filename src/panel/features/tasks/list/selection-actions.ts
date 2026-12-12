import type { Controller } from "../../../app/state/controller.ts";
import type { Filter, Task } from "../../../app/state/types.ts";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import {
  taskBatchWarning,
  type TaskBatchFailure,
} from "../controls/task-batches.ts";
import { isPinned } from "../pins/pin-order.ts";
import { visibleTasks } from "./selectors.ts";

export type SelectionAction = "archive" | "read" | "unread" | "pin" | "unpin";

/** Selection belongs to one scope, search and status filter. */
export const selectionView = (
  scope: number,
  search: string,
  filter: Filter | null,
) => JSON.stringify([scope, search, filter]);

/** Whether an action changes a selected task. */
const eligible = {
  archive: () => true,
  read: (task: Task) => Boolean(task.unread),
  unread: (task: Task) => !task.unread,
  pin: (task: Task) => !isPinned(task),
  unpin: isPinned,
};

/** How many of the selected tasks each action would change. */
export function selectionCounts(selected: Task[]) {
  const readCount = selected.filter(eligible.read).length;
  const pinCount = selected.filter(eligible.pin).length;

  return {
    archiveCount: selected.length,
    readCount,
    unreadCount: selected.length - readCount,
    pinCount,
    unpinCount: selected.length - pinCount,
  };
}

/** The listed tasks among `ids` that an action would change. */
export const selectionTargets = (
  controller: Controller,
  action: SelectionAction,
  ids: ReadonlySet<string>,
) =>
  visibleTasks(controller.getSnapshot()).filter(
    (task) => ids.has(task.id) && eligible[action](task),
  );

/** Names a failed selection action, such as "archive 2 tasks". */
function attempt(action: SelectionAction, count: number) {
  const tasks = count === 1 ? "1 task" : `${count} tasks`;

  return action === "read" || action === "unread"
    ? `mark ${tasks} ${action}`
    : `${action} ${tasks}`;
}

/**
 * Applies an action to the targets of a selection and reports a failure.
 * Returns the IDs that stay selected and what the action skipped.
 */
export async function applyToSelection(
  controller: Controller,
  action: SelectionAction,
  ids: ReadonlySet<string>,
  targets: Task[],
): Promise<{ ids: ReadonlySet<string>; notice?: string }> {
  const skipped = ids.size - targets.length;

  const finish = (
    left: ReadonlySet<string>,
    skipped: number,
    failure?: TaskBatchFailure,
  ) => {
    if (failure) {
      controller.reportActionFailure(
        `Could not ${attempt(action, failure.count)}. ${errorMessage(failure.error)}`,
      );
    }

    return { ids: left, notice: taskBatchWarning(skipped) };
  };

  try {
    if (action === "archive") {
      // Tasks with pending work stay selected until the user confirms.
      const result = await controller.taskActions.archive.archive(targets);
      const left = new Set(ids);
      for (const id of result.task_ids) left.delete(id);

      return finish(left, skipped + result.skipped.length, result.failure);
    }

    if (action === "pin" || action === "unpin") {
      const result = await controller.taskActions.pins.setPinned(
        targets,
        action === "pin",
      );

      return finish(ids, skipped + result.skipped.length, result.failure);
    }

    const result = await controller.taskActions.unread.setMany(
      targets,
      action === "read",
    );

    return finish(ids, skipped, result.failure);
  } catch (error) {
    return finish(ids, skipped, { count: targets.length, error });
  }
}
