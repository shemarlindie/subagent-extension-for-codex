import { projectKey } from "../../../src/core/shared/projects/project-key.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  READ_COMPLETED_PAGE_SIZE,
  type ReadCompletedCursor,
  type ReadCompletedPaging,
} from "../../../src/core/shared/tasks/read-completed-pages.ts";
import {
  matchesSearch,
  type ReplyExcerpt,
} from "../../../src/core/shared/tasks/task-list.ts";
import { blockedOnUser } from "../../../src/core/shared/tasks/wrap-up.ts";
import { previewArchivedAt } from "./archive-tools.ts";
import { previewPinPosition } from "./pin-tools.ts";
import { previewReadState } from "./unread-tools.ts";

/** A fixture task's read state, archive time and pin, for `app_list_tasks`. */
export const previewTaskMarks = (taskId: string) => ({
  read: previewReadState(taskId),
  archivedAt: previewArchivedAt(taskId),
  pinPosition: previewPinPosition(taskId),
});

/** Tasks in the service's list order: newest first by creation time, then ID. */
export const newestFirst = (tasks: Task[]) =>
  [...tasks].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) ||
      Number(b.id > a.id) - Number(b.id < a.id),
  );

const inScope = (
  task: Task,
  scope: { conversation_id?: unknown; repository?: unknown; project?: unknown },
) =>
  (typeof scope.conversation_id !== "string" ||
    task.conversation_id === scope.conversation_id) &&
  (typeof scope.repository !== "string" ||
    task.repository === scope.repository) &&
  (typeof scope.project !== "string" || projectKey(task) === scope.project);

/** Mirrors `app_list_tasks`' archive and include filters on top of the scope. */
export const listed = (task: Task, args: Record<string, unknown>) =>
  (Array.isArray(args.include) && args.include.includes(task.id)) ||
  (inScope(task, args) &&
    (args.archived === "include" ||
      (args.archived === "only") === Boolean(previewArchivedAt(task.id))));

type ListedTask = Pick<
  Task,
  | "id"
  | "status"
  | "repository"
  | "project"
  | "turn"
  | "created_at"
  | "title"
  | "description"
  | "worker_profile"
> & {
  unread?: boolean;
  reply?: ReplyExcerpt;
  pin_position?: number;
};

/**
 * Mirrors `app_list_tasks`, which lists read completed tasks as its
 * `read_completed` argument asks, always listing included, pinned, blocked
 * and the newest ones, and counts those it leaves out by project.
 * `tasks` run newest first.
 */
export function lightList<T extends ListedTask>(
  tasks: T[],
  args: Record<string, unknown>,
) {
  if (args.read_completed === "all") return { tasks };
  const include = Array.isArray(args.include) ? args.include : [];
  const search = typeof args.search === "string" ? args.search : "";

  const rows = tasks.map((task) => ({
    id: task.id,
    repository: projectKey(task),
    created_at: task.created_at,
    readCompleted:
      task.status === "completed" &&
      !task.unread &&
      task.pin_position === undefined &&
      !blockedOnUser(task, task.reply),
    matches: matchesSearch(task, search),
  }));

  const { ids, ...counts } = pageReadCompleted(
    rows,
    new Set([...include, tasks[0]?.id]),
    args.read_completed === "page"
      ? {
          through:
            args.read_completed_through as ReadCompletedPaging["through"],
          page: args.read_completed_page as string | undefined,
          search,
        }
      : undefined,
  );

  const listed = new Set(ids);

  return { tasks: tasks.filter((task) => listed.has(task.id)), ...counts };
}

/** A task's place in the list and whether paging applies to it. */
type PagedRow = {
  id: string;
  created_at: string;
  repository: string;
  /** A completed task the user has read, unpinned and not waiting on them. */
  readCompleted: boolean;
  /** Whether it matches the paging's search. */
  matches: boolean;
};

const olderThan = (row: ReadCompletedCursor, cursor: ReadCompletedCursor) =>
  row.created_at < cursor.created_at ||
  (row.created_at === cursor.created_at && row.key < cursor.key);

/**
 * Mirrors the service's `taskListRows` over fixture rows, which run newest
 * first, so their position from the end stands in for `key`. `keep` holds the
 * included tasks and the newest one.
 */
export function pageReadCompleted(
  rows: readonly PagedRow[],
  keep: ReadonlySet<string>,
  paging?: ReadCompletedPaging,
) {
  const through = { ...paging?.through };
  const added: Record<string, number> = {};

  // A row the list's pages hold, extending its project's cursor when a page takes it.
  const paged = (row: PagedRow & ReadCompletedCursor) => {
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
    through[row.repository] = { created_at: row.created_at, key: row.key };

    return true;
  };

  const ids: string[] = [];
  const counts: Record<string, number> = {};
  const matching: Record<string, number> = {};

  for (const [index, row] of rows.entries()) {
    const key = rows.length - index;

    if (!row.readCompleted || paged({ ...row, key }) || keep.has(row.id)) {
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
