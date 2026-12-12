import { and, eq, inArray, isNull, max, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { eventPayload } from "../../../../shared/events/payload.ts";
import type { Event } from "../../../../shared/events/types.ts";
import { MISSING_CHECKOUTS } from "../../../../shared/projects/project-key.ts";
import { READ_EVENTS } from "../../../../shared/tasks/conversation/unread.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import type { Database } from "../../../platform/database/database.ts";
import { projectRoots } from "../../projects/schema.ts";
import { eventColumns } from "./event-records.ts";
import { readOpenRequests } from "./input-requests.ts";
import { readWaiting } from "./message-store.ts";
import {
  archived,
  events,
  taskKey,
  tasks,
  taskSessions,
  taskTurns,
  taskWorkspaces,
} from "./schema.ts";
import {
  currentTurn,
  decodeEvent,
  decodeTask,
  encodeSession,
  encodeTask,
  encodeTurn,
  encodeWorkspace,
  taskColumns,
  type TaskParts,
} from "./stored.ts";

/** Which tasks a list takes by archive state. */
export const archivedFilters = ["exclude", "include", "only"] as const;

/** Narrows an owner's tasks by conversation, repository and archive state. */
export interface TaskFilters {
  conversation?: string;
  repository?: string;
  /** Panel grouping only. Repository filters always select one exact checkout. */
  project?: string;
  /** Saved project archive, or null for history outside saved projects. */
  archiveRoot?: string | null;
  /** Leaves archived tasks out, lists them too or lists only them. Omitted includes them. */
  archived?: (typeof archivedFilters)[number];
  /** Tasks to return whatever the other filters say. */
  include?: readonly string[];
  /** Only these tasks. */
  ids?: readonly string[];
}

/** Whether the task has activity the owner hasn't read, or they marked it unread. */
const unread = sql<number>`${tasks.marked_unread} or ${tasks.last_activity_event_id} > ${tasks.last_read_event_id}`;

/**
 * Records event `id` as the task's newest activity when its type makes the
 * task unread, as `READ_EVENTS` lists them. A reply that ended with a blocked
 * wrap-up also records its turn as `turn_blocked_on_owner`, and any other reply
 * clears it. The task list compares it with the task's turn, as
 * `blockedOnUser` does.
 */
export function recordActivity(
  orm: Database["orm"],
  taskId: string,
  id: number,
  type: string,
  data: Record<string, unknown>,
) {
  if (!READ_EVENTS.includes(type)) return;

  const wrapUp = data.wrap_up as { blocked?: unknown } | undefined;
  const blocked = wrapUp?.blocked === true && typeof data.turn === "number";

  orm
    .update(tasks)
    .set({
      last_activity_event_id: id,
      ...(type === "agent.reply" && {
        turn_blocked_on_owner: blocked ? (data.turn as number) : null,
      }),
    })
    .where(eq(tasks.id, taskId))
    .run();
}

/** Records how a turn ended on its row, from its `task.turn_ended` event and the task's error. */
export function recordTurnEnd(orm: Database["orm"], task: Task, event: Event) {
  const ended = eventPayload(event, "task.turn_ended");
  if (!ended) return;

  orm
    .update(taskTurns)
    .set({
      ended_event_id: event.id,
      ended_at: event.timestamp,
      outcome: ended.outcome,
      runtime_ms: ended.runtime_ms,
      cost_usd: ended.cost_usd,
      error: task.error,
      error_code: task.error_code,
    })
    .where(
      and(
        eq(taskTurns.task_key, taskKey(task.id)),
        eq(taskTurns.turn, ended.turn),
      ),
    )
    .run();
}

/** The missing group has no stored path. */
export function inProject(project: string) {
  return project === MISSING_CHECKOUTS
    ? isNull(tasks.project)
    : eq(tasks.project, project);
}

/** Prefer the main checkout's archive. Fall back to a separately saved folder. */
function archiveRoot(path: string | null) {
  const roots = sql`(select ${projectRoots.path} from ${projectRoots})`;

  if (path === null) {
    return sql`(${tasks.project} is null or ${tasks.project} not in ${roots}) and ${tasks.repository} not in ${roots}`;
  }

  return or(
    eq(tasks.project, path),
    and(
      eq(tasks.repository, path),
      sql`(${tasks.project} is null or ${tasks.project} not in ${roots})`,
    ),
  );
}

/** The condition for an owner's tasks that match `filters`. */
export function taskFilters(owner: string, filters: TaskFilters) {
  const matching = and(
    filters.conversation === undefined
      ? undefined
      : eq(tasks.conversation_id, filters.conversation),
    filters.repository === undefined
      ? undefined
      : eq(tasks.repository, filters.repository),
    filters.project === undefined ? undefined : inProject(filters.project),
    filters.archiveRoot === undefined
      ? undefined
      : archiveRoot(filters.archiveRoot),
    filters.archived === "only" ? sql`${archived} = 1` : undefined,
    filters.archived === "exclude" ? sql`${archived} = 0` : undefined,
    filters.ids === undefined ? undefined : inArray(tasks.id, [...filters.ids]),
  );

  return and(
    eq(tasks.owner, owner),
    matching && filters.include?.length
      ? or(inArray(tasks.id, filters.include), matching)
      : matching,
  );
}

/** Whether any owner has a task with this id. */
export function taskExists(orm: Database["orm"], id: string) {
  return !!orm
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.id, id))
    .get();
}

/** Writes a task's row and the rows of its workspace, session and current turn. */
export function saveTask(orm: Database["orm"], t: Task) {
  // These never change once the task exists.
  const { id, owner, created_at, project, ...changes } = encodeTask(t);

  orm
    .insert(tasks)
    .values({ id, owner, created_at, project, ...changes })
    .onConflictDoUpdate({ target: tasks.id, set: changes })
    .run();

  const workspace = encodeWorkspace(t);

  orm
    .insert(taskWorkspaces)
    .values({ task_key: taskKey(id), ...workspace })
    .onConflictDoUpdate({
      target: taskWorkspaces.task_key,
      set: {
        ...workspace,
        // Saving a removed workspace again keeps when it was removed.
        removed_at: sql`iif(excluded.removed_at is null, null, coalesce(${taskWorkspaces.removed_at}, excluded.removed_at))`,
        branch_deleted_at: sql`iif(excluded.branch_deleted_at is null, null, coalesce(${taskWorkspaces.branch_deleted_at}, excluded.branch_deleted_at))`,
      },
    })
    .run();

  const session = encodeSession(t);

  orm
    .insert(taskSessions)
    .values({ task_key: taskKey(id), ...session })
    .onConflictDoUpdate({ target: taskSessions.task_key, set: session })
    .run();

  // A task that hasn't started a turn has no turn state.
  if (!t.turn) return;
  const turn = encodeTurn(t);

  orm
    .insert(taskTurns)
    .values({ task_key: taskKey(id), turn: t.turn, ...turn })
    .onConflictDoUpdate({
      target: [taskTurns.task_key, taskTurns.turn],
      set: turn,
    })
    .run();
}

/**
 * Whether any task records this worktree branch or path. A task whose
 * worktree or branch was removed still claims both for its recreation.
 */
export function worktreeClaimed(
  orm: Database["orm"],
  branch: string,
  workspace: string,
) {
  return !!orm
    .select({ key: taskWorkspaces.task_key })
    .from(taskWorkspaces)
    .where(
      or(eq(taskWorkspaces.branch, branch), eq(taskWorkspaces.path, workspace)),
    )
    .get();
}

/**
 * Looks up what each task matching `where` holds in other tables. Few tasks
 * hold anything, so this reads those rows once for all of them.
 */
function readParts(orm: Database["orm"], where: SQL | undefined) {
  const waiting = readWaiting(orm, where);
  const requests = readOpenRequests(orm, where);

  return (id: string): TaskParts => ({
    ...(waiting.get(id) ?? { queue: [], pending_steers: [] }),
    pending_input: requests.get(id),
  });
}

/** The decoded tasks matching `where`, in `order`, up to `limit`. */
export function readTasks(
  orm: Database["orm"],
  where: SQL | undefined,
  order?: SQL,
  limit?: number,
): Task[] {
  const query = orm
    .select(taskColumns)
    .from(tasks)
    .leftJoin(taskTurns, currentTurn)
    .leftJoin(taskWorkspaces, eq(taskWorkspaces.task_key, tasks.key))
    .leftJoin(taskSessions, eq(taskSessions.task_key, tasks.key))
    .where(where)
    .orderBy(...(order ? [order] : []));

  const rows = (limit === undefined ? query : query.limit(limit)).all();
  const parts = readParts(orm, where);

  return rows.map((row) => decodeTask(row, parts(row.id)));
}

/**
 * The id of a task's newest event of `types`, as a subquery for a query that
 * reads `tasks`. Each task's lookup searches its own events by type.
 */
function newestEvent(orm: Database["orm"], types: readonly string[]) {
  const latest = alias(events, "latest");

  const id = orm
    .select({ id: max(latest.id) })
    .from(latest)
    .where(and(eq(latest.task_key, tasks.key), inArray(latest.type, types)));

  return sql<number | null>`(${id})`;
}

/** The owner's read mark, and whether later activity or their mark makes the task unread. */
export const readFields = {
  through: tasks.last_read_event_id,
  unread: unread.mapWith(Boolean),
};

/**
 * Fetch the task, latest reply, archive time, pin position and optional read
 * mark in one owner-scoped query.
 */
export function listEntries(
  orm: Database["orm"],
  owner: string,
  filters: TaskFilters,
  order: SQL,
  withRead: boolean,
) {
  const where = taskFilters(owner, filters);
  const parts = readParts(orm, where);

  return orm
    .select({
      task: taskColumns,
      reply: eventColumns,
      archivedAt: tasks.archived_at,
      pinPosition: tasks.pin_position,
      ...(withRead && { read: readFields }),
    })
    .from(tasks)
    .leftJoin(taskTurns, currentTurn)
    .leftJoin(taskWorkspaces, eq(taskWorkspaces.task_key, tasks.key))
    .leftJoin(taskSessions, eq(taskSessions.task_key, tasks.key))
    .leftJoin(events, eq(events.id, newestEvent(orm, ["agent.reply"])))
    .where(where)
    .orderBy(order)
    .all()
    .map(({ task, reply, archivedAt, pinPosition, read }) => ({
      task: decodeTask(task, parts(task.id)),
      reply: reply ? decodeEvent(reply, task.id) : undefined,
      archivedAt: archivedAt ?? undefined,
      pinPosition: pinPosition ?? undefined,
      read,
    }));
}
