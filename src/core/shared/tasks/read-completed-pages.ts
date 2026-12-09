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
 * first by creation time, then by ID.
 */
export type ReadCompletedCursor = { created_at: string; id: string };

/** What a paged list read asks for. */
export type ReadCompletedPaging = {
  /** Each project's loaded read completed tasks reach back to its cursor. */
  through?: Record<string, ReadCompletedCursor>;
  /** The project whose next page to add. */
  page?: string;
  /** Pages hold only read completed tasks that match it. */
  search?: string;
};

/** A task's place in the list and whether paging applies to it. */
export type PagedRow = ReadCompletedCursor & {
  repository: string;
  /** A completed task the user has read, unpinned and not waiting on them. */
  readCompleted: boolean;
  /** Whether it matches the paging's search. */
  matches: boolean;
};

const olderThan = (row: ReadCompletedCursor, cursor: ReadCompletedCursor) =>
  row.created_at < cursor.created_at ||
  (row.created_at === cursor.created_at && row.id < cursor.id);

/**
 * The tasks a list read returns from `rows`, newest first, and the read
 * completed tasks it leaves out. Every task that isn't read completed is
 * listed, and so is every one in `keep`. Without `paging`, the rest are left
 * out. With it, each project lists its read completed tasks that match the
 * search back to its cursor, or a first page without one, plus a page past
 * the cursor for `paging.page`.
 *
 * `read_completed` counts, by repository, the read completed tasks left out,
 * whatever the search. With a search, `read_completed_matching` counts those
 * that match it. `read_completed_through` holds each project's cursor after
 * this read.
 */
export function pageReadCompleted(
  rows: readonly PagedRow[],
  keep: ReadonlySet<string>,
  paging?: ReadCompletedPaging,
) {
  const through = { ...paging?.through };
  const added: Record<string, number> = {};

  // A row the list's pages hold, extending its project's cursor when a page takes it.
  const paged = (row: PagedRow) => {
    if (!paging || !row.matches) return false;
    const cursor = paging.through?.[row.repository];
    if (cursor && !olderThan(row, cursor)) return true;

    const count = added[row.repository] ?? 0;

    if (
      (cursor && paging.page !== row.repository) ||
      count >= READ_COMPLETED_PAGE_SIZE
    ) {
      return false;
    }

    added[row.repository] = count + 1;
    through[row.repository] = { created_at: row.created_at, id: row.id };

    return true;
  };

  const ids: string[] = [];
  const counts: Record<string, number> = {};
  const matching: Record<string, number> = {};

  for (const row of rows) {
    if (!row.readCompleted || paged(row) || keep.has(row.id)) {
      ids.push(row.id);
      continue;
    }

    counts[row.repository] = (counts[row.repository] ?? 0) + 1;

    if (row.matches) {
      matching[row.repository] = (matching[row.repository] ?? 0) + 1;
    }
  }

  return {
    ids,
    read_completed: counts,
    ...(paging && { read_completed_through: through }),
    ...(paging?.search && { read_completed_matching: matching }),
  };
}
