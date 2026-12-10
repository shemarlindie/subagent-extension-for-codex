import { pendingWork } from "./pending-work.ts";

/** The tasks an archive or unarchive changed, and those it skipped. */
export type ArchiveResult = { task_ids: string[]; skipped: string[] };

/**
 * Whether a task can be archived as it is: it has stopped, with no request
 * waiting for an answer and no message waiting for a turn. Archiving any other
 * task stops its pending work first, which the user confirms.
 */
export const archivable = (task: Parameters<typeof pendingWork>[0]) =>
  !pendingWork(task);
