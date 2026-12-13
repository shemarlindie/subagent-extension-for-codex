import type { RowKind } from "../../../../core/shared/tasks/task-status.ts";

export {
  rowStatus,
  statusLabel,
  stopped,
} from "../../../../core/shared/tasks/task-status.ts";

/**
 * A working task's dot pulses gray, and a queued one stays gray. One that
 * needs input or is paused by a rate limit needs attention and shows yellow.
 * Rows leave out the dot for quiet statuses, and the label carries the exact
 * status.
 */
export type StatusTone = "working" | "queued" | "attention" | "quiet";

const STATUS_TONES: Record<RowKind, StatusTone> = {
  starting: "working",
  running: "working",
  queued: "queued",
  paused: "attention",
  input: "attention",
  failed: "quiet",
  waiting: "quiet",
  interrupted: "quiet",
  completed: "quiet",
};

export const statusTone = (kind: RowKind) => STATUS_TONES[kind];
