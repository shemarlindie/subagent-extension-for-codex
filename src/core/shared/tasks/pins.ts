/**
 * A pin change. A pinned task goes just before `before`, or last when
 * `before` is missing or not pinned. Unpinning ignores `before`.
 */
export type TaskPin = { task_id: string; pinned: boolean; before?: string };

/** The tasks a pin change changed, and those it skipped. */
export type PinResult = { task_ids: string[]; skipped: string[] };

/**
 * Applies pin changes in turn to `order`, the pinned task IDs from first to
 * last, and returns the new order.
 */
export function reorderPins(order: string[], pins: TaskPin[]) {
  const next = order.slice();

  for (const { task_id, pinned, before } of pins) {
    const from = next.indexOf(task_id);
    if (from >= 0) next.splice(from, 1);
    if (!pinned) continue;

    const to = before === undefined ? -1 : next.indexOf(before);
    next.splice(to < 0 ? next.length : to, 0, task_id);
  }

  return next;
}
