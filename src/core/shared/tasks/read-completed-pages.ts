/** How many read completed tasks a page adds to a project's list. */
export const READ_COMPLETED_PAGE_SIZE = 25;

/**
 * How a task list read takes completed tasks the user has read: leaves them
 * out, pages them or returns every one.
 */
export const readCompletedModes = ["none", "page", "all"] as const;

export type ReadCompletedMode = (typeof readCompletedModes)[number];

/**
 * A project's oldest read completed task a list loaded. Lists run newest
 * first by creation time, then by `key`, the order tasks were made in.
 */
export type ReadCompletedCursor = { created_at: string; key: number };

/** What a paged list read asks for. */
export type ReadCompletedPaging = {
  /** Each project's loaded read completed tasks reach back to its cursor. */
  through?: Record<string, ReadCompletedCursor>;
  /** The project whose next page to add. */
  page?: string;
  /** Pages hold only read completed tasks that match it. */
  search?: string;
};
