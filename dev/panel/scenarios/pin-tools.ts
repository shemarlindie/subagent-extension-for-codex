import type { Task } from "../../../src/core/shared/tasks/model.ts";
import type { TaskPin } from "../../../src/core/shared/tasks/pins.ts";

// Fixture tasks start unpinned, so existing scenarios list them as before.
const pins = new Map<string, number>();

/** A fixture task's place in the Pinned group, until the preview reloads. */
export const previewPinPosition = (taskId: string) => pins.get(taskId);

/** Unpins a fixture task, as archiving it does on the service. */
export const previewUnpin = (taskId: string) => pins.delete(taskId);

/** Pins, moves or unpins fixture tasks. */
export function previewPinTool(tasks: Task[], args: Record<string, unknown>) {
  const changed = (args.pins as TaskPin[]).map(({ task_id, position }) => {
    if (!tasks.some((task) => task.id === task_id)) {
      throw new Error("Task not found");
    }

    if (position === null) pins.delete(task_id);
    else pins.set(task_id, position);

    return task_id;
  });

  return { task_ids: changed, skipped: [] };
}
