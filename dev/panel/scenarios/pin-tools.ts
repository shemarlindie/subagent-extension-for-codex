import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  reorderPins,
  type TaskPin,
} from "../../../src/core/shared/tasks/pins.ts";

// Fixture tasks start unpinned, so existing scenarios list them as before.
let order: string[] = [];

/** A fixture task's place among the pins, until the preview reloads. */
export const previewPinPosition = (taskId: string) => {
  const position = order.indexOf(taskId);

  return position < 0 ? undefined : position;
};

/** Unpins a fixture task, as archiving it does on the service. */
export const previewUnpin = (taskId: string) => {
  order = order.filter((id) => id !== taskId);
};

/** Pins, moves or unpins fixture tasks. */
export function previewPinTool(tasks: Task[], args: Record<string, unknown>) {
  const pins = args.pins as TaskPin[];

  for (const { task_id } of pins) {
    if (!tasks.some((task) => task.id === task_id)) {
      throw new Error("Task not found");
    }
  }

  order = reorderPins(order, pins);

  return { task_ids: pins.map((pin) => pin.task_id), skipped: [] };
}
