import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from "drizzle-orm";

import { MISSING_CHECKOUTS } from "../../../../shared/projects/project-key.ts";
import {
  READ_COMPLETED_PAGE_SIZE,
  type ReadCompletedCursor,
  type ReadCompletedPaging,
} from "../../../../shared/tasks/read-completed-pages.ts";
import {
  matchesSearch,
  type PanelTask,
} from "../../../../shared/tasks/task-list.ts";
import type { Database } from "../../../platform/database/database.ts";
import { attention, openRequest, taskInputRequests, tasks } from "./schema.ts";
import {
  inProject,
  readFields,
  taskFilters,
  type TaskFilters,
} from "./task-rows.ts";

/** The SQL function `searchMatch` calls, registered by `registerTaskSearch`. */
const SEARCH_FUNCTION = "task_matches_search";

/** The shortest search the trigram index in `task_search` can match. */
const INDEXED_SEARCH_LENGTH = 3;

/**
 * Prepares the connection for task list searches, which match as the panel's
 * `matchesSearch` does. Registers the SQL function shorter searches use, and
 * creates the temporary table longer ones fill from the full-text index.
 */
export function registerTaskSearch(database: Database) {
  database.client.exec(
    "create temp table if not exists task_search_hits (key integer primary key)",
  );

  database.client.function(
    SEARCH_FUNCTION,
    { deterministic: true },
    (id, title, description, workerProfile, repository, branch, search) =>
      Number(
        matchesSearch(
          {
            id: String(id),
            title: title as string | null,
            description: description as string | null,
            worker_profile: workerProfile as string | null,
            repository: String(repository),
            checkout_branch: branch as string | null,
          },
          String(search),
        ),
      ),
  );
}

const bodyText = (field: string) =>
  sql<string>`json_extract(${tasks.body}, ${`$.${field}`})`;

/** Whether the full-text index can match a search. */
const indexed = (search: string) => [...search].length >= INDEXED_SEARCH_LENGTH;

/**
 * Whether a task matches a task list search. An indexed search reads the hits
 * `findSearchHits` stored. The unary plus keeps the planner on the task list
 * indexes, since it has no statistics for the temporary table.
 */
const searchMatch = (search: string) =>
  indexed(search)
    ? sql<number>`(+${tasks.key} in temp.task_search_hits)`
    : sql<number>`${sql.raw(SEARCH_FUNCTION)}(${tasks.id}, ${bodyText("title")}, ${bodyText("description")}, ${bodyText("worker_profile")}, ${tasks.repository}, ${bodyText("checkout_branch")}, ${search})`;

/**
 * Replaces the search hits with the keys of the tasks whose searched text
 * contains `search`, matched once through the full-text index for the whole
 * read.
 */
function findSearchHits(orm: Database["orm"], search: string) {
  const phrase = `"${search.replaceAll('"', '""')}"`;

  orm.run(sql`delete from temp.task_search_hits`);

  orm.run(
    sql`insert into temp.task_search_hits select rowid from task_search where task_search match ${phrase}`,
  );
}

/** A completed task the owner has read, unpinned and not waiting on them. */
const readCompleted = and(sql`${attention} = 0`, isNull(tasks.pin_position));

const newestFirst = [desc(tasks.created_at), desc(tasks.key)];
const position = sql`(${tasks.created_at}, ${tasks.key})`;

const at = (cursor: ReadCompletedCursor) =>
  sql`(${cursor.created_at}, ${cursor.key})`;

/**
 * The rows matching `where` that a paged read lists for one project, newest
 * first: those back to its cursor, then, without a cursor or with `more`, a
 * page past it. `added` holds the page.
 */
function projectPage(
  orm: Database["orm"],
  where: SQL | undefined,
  cursor: ReadCompletedCursor | undefined,
  more: boolean,
) {
  const rows = (condition?: SQL, limit?: number) => {
    const query = orm
      .select({ id: tasks.id, created_at: tasks.created_at, key: tasks.key })
      .from(tasks)
      .where(and(where, condition))
      .orderBy(...newestFirst);

    return limit ? query.limit(limit).all() : query.all();
  };

  return {
    loaded: cursor ? rows(sql`${position} >= ${at(cursor)}`) : [],
    added:
      !cursor || more
        ? rows(
            cursor && sql`${position} < ${at(cursor)}`,
            READ_COMPLETED_PAGE_SIZE,
          )
        : [],
  };
}

/** The tasks matching `scope` that always list: pinned or needing attention. */
function listedIds(orm: Database["orm"], scope: SQL | undefined) {
  const ids = (condition: SQL) =>
    orm
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(scope, condition))
      .all()
      .map((row) => row.id);

  return [...ids(sql`${attention} = 1`), ...ids(isNotNull(tasks.pin_position))];
}

/**
 * The task IDs a task list read returns and the read completed tasks it
 * leaves out.
 *
 * Every task matching `filters` that isn't read completed is listed, and so
 * are the newest such task and those in `include`. Without `paging`, read
 * completed tasks are left out. With it, each project lists its read
 * completed tasks that match the search back to its cursor, or a first page
 * without one, plus a page past the cursor for `paging.page`.
 *
 * `read_completed` counts, by project, the read completed tasks left out,
 * whatever the search. With a search, `read_completed_matching` counts those
 * that match it. `read_completed_through` holds each project's cursor after
 * this read.
 */
export function taskListRows(
  orm: Database["orm"],
  owner: string,
  filters: Omit<TaskFilters, "include">,
  include: readonly string[] = [],
  paging?: ReadCompletedPaging,
) {
  const scope = taskFilters(owner, filters);
  const search = paging?.search ?? "";
  if (indexed(search)) findSearchHits(orm, search);
  const matches = search ? searchMatch(search) : sql<number>`1`;

  // The default selection falls back to the newest task.
  const newest = orm
    .select({ id: tasks.id })
    .from(tasks)
    .where(scope)
    .orderBy(...newestFirst)
    .limit(1)
    .get();

  const keep = new Set(include);
  if (newest) keep.add(newest.id);

  const ids = new Set(listedIds(orm, scope));

  const counts: Record<string, number> = {};
  const matching: Record<string, number> = {};
  const through = { ...paging?.through };

  // Leaves a listed read completed task out of its project's counts.
  const listed = (group: string, id: string, match: boolean) => {
    counts[group] = (counts[group] ?? 0) - 1;
    if (match) matching[group] = (matching[group] ?? 0) - 1;
    ids.add(id);
  };

  const totals = orm
    .select({
      project: tasks.project,
      total: count(),
      matching: sql<number>`sum(${matches})`,
    })
    .from(tasks)
    .where(and(scope, readCompleted))
    .groupBy(tasks.project)
    .all();

  for (const { project, total, matching: matched } of totals) {
    const group = groupKey(project);
    counts[group] = total;
    matching[group] = matched;
    if (!paging || !matched) continue;

    const { loaded, added } = projectPage(
      orm,
      and(
        scope,
        readCompleted,
        inProject(group),
        search ? sql`${matches}` : undefined,
      ),
      paging.through?.[group],
      paging.page === group,
    );

    for (const row of [...loaded, ...added]) listed(group, row.id, true);
    const last = added.at(-1);

    if (last) {
      through[group] = { created_at: last.created_at, key: last.key };
    }
  }

  // Kept read completed tasks that no page listed.
  const kept = [...keep].filter((id) => !ids.has(id));

  if (kept.length) {
    for (const row of orm
      .select({
        id: tasks.id,
        project: tasks.project,
        match: matches,
      })
      .from(tasks)
      .where(and(scope, readCompleted, inArray(tasks.id, kept)))
      .all()) {
      listed(groupKey(row.project), row.id, !!row.match);
    }
  }

  return {
    ids: [...ids, ...keep],
    read_completed: nonZero(counts),
    ...(paging && { read_completed_through: through }),
    ...(search && { read_completed_matching: nonZero(matching) }),
  };
}

const groupKey = (project: string | null) => project ?? MISSING_CHECKOUTS;

const nonZero = (counts: Record<string, number>) =>
  Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));

/** Read unarchived preview fields across all projects and pages of a conversation. */
export function previewRows(
  orm: Database["orm"],
  owner: string,
  conversation: string,
) {
  return orm
    .select({
      id: tasks.id,
      title: bodyText("title"),
      status: sql<PanelTask["status"]>`${tasks.status}`,
      turn: tasks.current_turn,
      blocked: tasks.turn_blocked_on_owner,
      error: tasks.error,
      error_code: tasks.error_code,
      unread: readFields.unread,
      pending_input: { tool: taskInputRequests.tool },
    })
    .from(tasks)
    .leftJoin(
      taskInputRequests,
      and(eq(tasks.key, taskInputRequests.task_key), openRequest),
    )
    .where(taskFilters(owner, { conversation, archived: "exclude" }))
    .orderBy(...newestFirst)
    .all();
}
