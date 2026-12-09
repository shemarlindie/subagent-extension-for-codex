/**
 * A pin change: `position` pins or moves the task to that place in the
 * Pinned group, where lower comes first, and null unpins it.
 */
export type TaskPin = { task_id: string; position: number | null };

/** The tasks a pin change changed, and those it skipped. */
export type PinResult = { task_ids: string[]; skipped: string[] };
