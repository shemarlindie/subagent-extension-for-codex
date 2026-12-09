import {
  and,
  eq,
  inArray,
  isNotNull,
  max,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { READ_EVENTS } from "../../../../shared/tasks/conversation/unread.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import type { Database } from "../../../platform/database/database.ts";
import { eventColumns } from "./event-records.ts";
import { events, taskArchive, taskPins, taskRead, tasks } from "./schema.ts";
import { decodeEvent, decodeTask } from "./stored.ts";

/** Which tasks a list takes by archive state. */
export const archivedFilters = ["exclude", "include", "only"] as const;

/** Narrows an owner's tasks by conversation, repository and archive state. */
export interface TaskFilters {
  conversation?: string;
  repository?: string;
  /** Leaves archived tasks out, lists them too or lists only them. Omitted includes them. */
  archived?: (typeof archivedFilters)[number];
  /** Tasks to return whatever the other filters say. */
  include?: readonly string[];
  /** Only these tasks. */
  ids?: readonly string[];
}

/** A task the user archived. */
const archived = sql`exists (select 1 from ${taskArchive} where ${taskArchive.task_id} = ${tasks.id})`;

/**
 * The latest turn's reply ended with a blocked wrap-up, as `blockedOnUser`
 * decides, so the task waits on the user's answer.
 */
const blocked = sql`coalesce((select json_extract(reply.data, '$.wrap_up.blocked') = 1 and json_extract(reply.data, '$.turn') = json_extract(${tasks.body}, '$.turn') from ${events} reply where reply.task_id = ${tasks.id} and reply.type = 'agent.reply' order by reply.id desc limit 1), 0)`;

/** A field of the task's read mark, 0 without one. */
const readMark = (field: typeof taskRead.through | typeof taskRead.unread) =>
  sql<number>`coalesce((select ${field} from ${taskRead} where ${taskRead.task_id} = ${tasks.id}), 0)`;

const through = readMark(taskRead.through);

/** Both list filtering and per-task indicators use the same read mark. */
function unread(orm: Database["orm"]) {
  return sql<number>`${readMark(taskRead.unread)} or coalesce(${newestEvent(orm, READ_EVENTS)}, 0) > ${through}`;
}

/**
 * Stores whether a task needs the owner's attention: 0 when it is completed,
 * not blocked on them and read, and 1 otherwise. The store calls this in the
 * transaction of every write to those inputs.
 */
export function refreshAttention(orm: Database["orm"], id: string) {
  orm
    .update(tasks)
    .set({
      attention: sql`case when ${tasks.status} = 'completed' and not ${blocked} and not (${unread(orm)}) then 0 else 1 end`,
    })
    .where(eq(tasks.id, id))
    .run();
}

/** The condition for an owner's tasks that match `filters`. */
export function taskFilters(
  owner: string,
  filters: TaskFilters,
  archivedRow = archived,
) {
  const matching = and(
    filters.conversation === undefined
      ? undefined
      : eq(tasks.conversation_id, filters.conversation),
    filters.repository === undefined
      ? undefined
      : eq(tasks.repository, filters.repository),
    filters.archived === "only" ? archivedRow : undefined,
    filters.archived === "exclude" ? not(archivedRow) : undefined,
    filters.ids === undefined ? undefined : inArray(tasks.id, [...filters.ids]),
  );

  return and(
    eq(tasks.owner, owner),
    matching && filters.include?.length
      ? or(inArray(tasks.id, filters.include), matching)
      : matching,
  );
}

const bodyText = (field: string) =>
  sql<string | null>`json_extract(${tasks.body}, ${`$.${field}`})`;

/** The fields a task list search matches. */
const searchFields = {
  title: bodyText("title"),
  description: bodyText("description"),
  worker_profile: bodyText("worker_profile"),
};

/**
 * Each task matching `where`, in `order`, with its repository and creation
 * time, whether it is pinned and whether it is a completed task the owner has
 * read. `withText` adds the fields a list search matches. Bodies stay
 * undecoded.
 */
export function readCompletedFlags(
  orm: Database["orm"],
  where: SQL | undefined,
  order: SQL,
  withText: boolean,
) {
  return orm
    .select({
      id: tasks.id,
      repository: sql<string>`${tasks.repository}`,
      created_at: sql<string>`${tasks.created_at}`,
      pinned: sql<number>`${taskPins.task_id} is not null`.mapWith(Boolean),
      readCompleted:
        sql<number>`${tasks.status} = 'completed' and not ${blocked} and not (${unread(orm)})`.mapWith(
          Boolean,
        ),
      ...(withText && searchFields),
    })
    .from(tasks)
    .leftJoin(taskPins, eq(taskPins.task_id, tasks.id))
    .where(where)
    .orderBy(order)
    .all();
}

/** Whether any owner has a task with this id. */
export function taskExists(orm: Database["orm"], id: string) {
  return !!orm
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.id, id))
    .get();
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
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      sql`json_extract(${tasks.body}, '$.branch') = ${branch} or json_extract(${tasks.body}, '$.workspace') = ${workspace}`,
    )
    .get();
}

/** The decoded tasks matching `where`, in `order`, up to `limit`. */
export function readTasks(
  orm: Database["orm"],
  where: SQL | undefined,
  order?: SQL,
  limit?: number,
): Task[] {
  const query = orm
    .select({ id: tasks.id, body: tasks.body })
    .from(tasks)
    .where(where)
    .orderBy(...(order ? [order] : []));

  return (limit === undefined ? query : query.limit(limit))
    .all()
    .map((row) => decodeTask(row.id, row.body));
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
    .where(and(eq(latest.task_id, tasks.id), inArray(latest.type, types)));

  return sql<number | null>`(${id})`;
}

/** The persisted read mark and any later event that makes a task unread. */
export function readFields(orm: Database["orm"]) {
  return { through, unread: unread(orm).mapWith(Boolean) };
}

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
  return orm
    .select({
      id: tasks.id,
      body: tasks.body,
      reply: eventColumns,
      archivedAt: taskArchive.archived_at,
      pinPosition: taskPins.position,
      ...(withRead && { read: readFields(orm) }),
    })
    .from(tasks)
    .leftJoin(taskArchive, eq(taskArchive.task_id, tasks.id))
    .leftJoin(taskPins, eq(taskPins.task_id, tasks.id))
    .leftJoin(events, eq(events.id, newestEvent(orm, ["agent.reply"])))
    .where(taskFilters(owner, filters, isNotNull(taskArchive.task_id)))
    .orderBy(order)
    .all()
    .map(({ id, body, reply, archivedAt, pinPosition, read }) => ({
      task: decodeTask(id, body),
      reply: reply ? decodeEvent(reply) : undefined,
      archivedAt: archivedAt ?? undefined,
      pinPosition: pinPosition ?? undefined,
      read,
    }));
}
