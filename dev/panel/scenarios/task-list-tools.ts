import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  pageReadCompleted,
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
  scope: { conversation_id?: unknown; repository?: unknown },
) =>
  (typeof scope.conversation_id !== "string" ||
    task.conversation_id === scope.conversation_id) &&
  (typeof scope.repository !== "string" ||
    task.repository === scope.repository);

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
 * and the newest ones, and counts those it leaves out by repository.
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
    repository: task.repository,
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
