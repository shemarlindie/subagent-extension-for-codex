import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type SQLiteColumn,
} from "drizzle-orm/sqlite-core";

import {
  deliveries,
  type InputPresentation,
} from "../../../../shared/tasks/model.ts";
import type { TaskPlan } from "../../../../shared/tasks/plan.ts";

/** The task columns the list expressions read. */
interface ListColumns {
  status: SQLiteColumn;
  archived_at: SQLiteColumn;
  pin_position: SQLiteColumn;
  last_read_event_id: SQLiteColumn;
  last_activity_event_id: SQLiteColumn;
  marked_unread: SQLiteColumn;
  turn_blocked_on_owner: SQLiteColumn;
  current_turn: SQLiteColumn;
}

const archivedOf = (t: ListColumns) =>
  sql<boolean>`(${t.archived_at} is not null)`;

// The task waits on its owner while `turn_blocked_on_owner` is its turn.
const attentionOf = (t: ListColumns) =>
  sql<boolean>`(not (${t.status} = 'completed' and ${t.turn_blocked_on_owner} is not ${t.current_turn} and not ${t.marked_unread} and ${t.last_read_event_id} >= ${t.last_activity_event_id}))`;

/**
 * One row per task. `id` is the task's identity outside storage. `key` numbers
 * tasks in the order they were made. Other tables reference it, it breaks ties
 * in creation time, and it is the rowid of the `task_search` full-text index,
 * which `VACUUM` keeps. SQLite can reuse a deleted task's key. `owner` scopes
 * every lookup. `current_turn` counts the turns started, including the
 * running one, and its `task_turns` row holds that turn's state. The JSON
 * `body` holds the task's display fields and launch options, and the session
 * state its provider reports in `provider_options`.
 *
 * The owner's state lives on the row: when they archived the task, their pin
 * position, the newest event they have read and whether they marked it unread.
 * `last_activity_event_id` is the newest event that makes the task unread.
 * `turn_blocked_on_owner` is the turn whose newest reply waits on the owner, so
 * the next turn moves past it without a write. The task list indexes hold the
 * `archived` and `attention` expressions over them, which queries must compare
 * with 0 or 1 to use the indexes.
 */
export const tasks = sqliteTable(
  "tasks",
  {
    key: integer().primaryKey(),
    id: text().notNull().unique(),
    owner: text().notNull(),
    status: text().notNull(),
    created_at: text().notNull(),
    conversation_id: text(),
    repository: text().notNull(),
    /** Main checkout for list grouping. Older tasks may have lost their checkout. */
    project: text(),
    created_by: text({ enum: ["user", "parent"] }).notNull(),
    provider: text().notNull(),
    /** Null when the provider chooses. */
    model: text(),
    waiting_reason: text(),
    /** The totals of finished turns. Cost is null when none was reported. */
    runtime_ms: integer().notNull().default(0),
    cost_usd: real(),
    /** Why the latest turn failed. */
    error: text(),
    error_code: text(),
    /** How many visuals the worker has shown, which numbers the next one. */
    visuals: integer(),
    body: text().notNull(),
    archived_at: text(),
    archive_cleaned_at: text(),
    pin_position: integer(),
    last_read_event_id: integer().notNull().default(0),
    marked_unread: integer({ mode: "boolean" }).notNull().default(false),
    last_activity_event_id: integer().notNull().default(0),
    turn_blocked_on_owner: integer(),
    current_turn: integer().notNull().default(0),
    queue_paused: integer({ mode: "boolean" }).notNull().default(false),
    /** Input is held until the user retries the turn that should have had it. */
    retry_pending: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("tasks_unresolved")
      .on(t.repository)
      .where(sql`${t.project} is null`),
    index("tasks_by_project").on(
      t.owner,
      archivedOf(t),
      attentionOf(t),
      t.pin_position,
      t.project,
      t.created_at,
      t.key,
      t.id,
    ),
    index("tasks_newest").on(t.owner, archivedOf(t), t.created_at, t.key, t.id),
    index("tasks_pinned")
      .on(t.owner, t.pin_position)
      .where(sql`${t.pin_position} is not null`),
    index("tasks_archive_cleanup")
      .on(t.archived_at)
      .where(
        sql`${t.archived_at} is not null and ${t.archive_cleaned_at} is null`,
      ),
    index("tasks_owner_conversation").on(
      t.owner,
      t.conversation_id,
      t.created_at,
    ),
    index("tasks_status").on(t.status),
  ],
);

/**
 * The key of the task with this id, for a query on a table that references
 * tasks. Join `tasks` instead when a query reads many tasks.
 */
export const taskKey = (id: string) =>
  sql<number>`(select ${tasks.key} from ${tasks} where ${tasks.id} = ${id})`;

/** Whether the owner archived the task, as the task list indexes hold it. */
export const archived = archivedOf(tasks);

/**
 * Whether the task needs the owner's attention, as the task list indexes hold
 * it: false only for a completed task that isn't blocked on the owner, that
 * they haven't marked unread and whose activity they have read.
 */
export const attention = attentionOf(tasks);

/** Explicit turn assignment. Keep its JSON type and let the decoder identify malformed events. */
export const serviceTurn = sql`case when json_valid(data) then json_extract(data, '$.service_turn') end`;

export const events = sqliteTable(
  "events",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    task_key: integer()
      .notNull()
      .references(() => tasks.key, { onDelete: "cascade" }),
    type: text().notNull(),
    timestamp: text().notNull(),
    /** Native occurrence time in UTC, when the provider supplies it. */
    occurred_at: text(),
    data: text().notNull(),
    response_ref: text(),
    original_response: text(),
    /** Whether Chat shows the event, as `isChatEvent` decides. */
    chat: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("events_task").on(t.task_key, t.id),
    index("events_task_service_turn")
      .on(t.task_key, serviceTurn, t.id)
      .where(sql`${serviceTurn} is not null`),
    index("events_task_type").on(t.task_key, t.type, t.id),
    index("events_task_chat").on(t.task_key, t.chat, t.id),
    index("events_task_occurred").on(
      t.task_key,
      sql`coalesce(${t.occurred_at}, ${t.timestamp})`,
      t.id,
    ),
    uniqueIndex("events_response").on(t.response_ref),
  ],
);

/**
 * Worker updates the parent agent still has to pick up, by event. A message
 * read that returns an update, the user's dismissal or the end of its request
 * clears it by deleting its row.
 */
export const pendingUpdates = sqliteTable(
  "task_pending_updates",
  {
    event_id: integer()
      .primaryKey()
      .references(() => events.id, { onDelete: "cascade" }),
    task_key: integer()
      .notNull()
      .references(() => tasks.key, { onDelete: "cascade" }),
    /**
     * The request of an `agent.input_required` update. `Store.save` deletes
     * the row once the task's `pending_input` is another request or none.
     */
    request_id: text(),
  },
  (t) => [index("task_pending_updates_request").on(t.task_key, t.request_id)],
);

/**
 * One row per turn a task started. Saving the task writes its current turn's
 * state. Appending the turn's `task.turn_ended` event, `ended_event_id`,
 * writes how it ended. A turn interrupted by a service restart has no end.
 */
export const taskTurns = sqliteTable(
  "task_turns",
  {
    task_key: integer()
      .notNull()
      .references(() => tasks.key, { onDelete: "cascade" }),
    turn: integer().notNull(),
    /** Null until the turn's worker starts. */
    started_at: text(),
    plan: text({ mode: "json" }).$type<TaskPlan>(),
    root_finished_at: text(),
    budget_raised_cost: integer({ mode: "boolean" }).notNull().default(false),
    budget_raised_runtime: integer({ mode: "boolean" })
      .notNull()
      .default(false),
    ended_event_id: integer(),
    ended_at: text(),
    outcome: text({ enum: ["completed", "failed", "interrupted"] }),
    runtime_ms: integer(),
    /** Null when the provider reported no cost. */
    cost_usd: real(),
    error: text(),
    error_code: text(),
  },
  (t) => [primaryKey({ columns: [t.task_key, t.turn] })],
);

/**
 * Where each task works. A worktree task keeps its `path` and `branch` after
 * they are removed, so a follow-up can make them again.
 */
export const taskWorkspaces = sqliteTable(
  "task_workspaces",
  {
    task_key: integer()
      .primaryKey()
      .references(() => tasks.key, { onDelete: "cascade" }),
    strategy: text({ enum: ["worktree", "current_repo"] }).notNull(),
    /** Null until the workspace is ready. */
    path: text(),
    branch: text(),
    /** Null when the repository had no commit as the task started. */
    base_commit: text(),
    /** The workspace had no Git work tree when the latest turn started. */
    no_git: integer({ mode: "boolean" }).notNull().default(false),
    /** Why a saved worktree default couldn't apply. */
    fallback: text({ enum: ["no_git", "no_commits"] }),
    removed_at: text(),
    branch_deleted_at: text(),
  },
  (t) => [
    index("task_workspaces_path").on(t.path),
    index("task_workspaces_branch").on(t.branch),
  ],
);

/** The provider session each task resumes. */
export const taskSessions = sqliteTable("task_sessions", {
  task_key: integer()
    .primaryKey()
    .references(() => tasks.key, { onDelete: "cascade" }),
  session_id: text(),
  owner: text(),
  state_ref: text(),
  /** The session's total cost when the provider last reported it. */
  cost_usd: real(),
  /** The last confirmed native session tree, kept when its cleanup fails. */
  deletion_version: text(),
  /** A start found no native trust decision for the task's folder. */
  folder_trust_pending: integer({ mode: "boolean" }).notNull().default(false),
});

// Literal states, since SQLite can't match a bound value to a partial index.
const waitingOf = (t: { state: SQLiteColumn }) =>
  sql<boolean>`${t.state} in ('queued', 'steering')`;

/**
 * One row per message sent to a task, kept for the task's life. `state` says
 * where the message is:
 *
 * - `queued` messages each start a turn of their own.
 * - `steering` ones were sent into the running turn, which hasn't taken them.
 * - `delivered` ones are the worker's. `turn` is the turn whose session
 *   received the message, and null until it has.
 * - `removed` ones left the queue and can be restored.
 *
 * `position` is the message's place among those in the same state. A send with
 * a request ID also keeps what a retry is checked against and returns:
 * `fingerprint` and `accepted_as`.
 */
export const taskMessages = sqliteTable(
  "task_messages",
  {
    task_key: integer()
      .notNull()
      .references(() => tasks.key, { onDelete: "cascade" }),
    message_id: text().notNull(),
    state: text({ enum: ["queued", "steering", "delivered", "removed"] })
      .notNull()
      .default("delivered"),
    position: integer().notNull(),
    message: text().notNull(),
    sender: text({ enum: ["user", "parent"] }).notNull(),
    turn: integer(),
    /** How a waiting message was sent. Its instruction event keeps this for good. */
    delivery: text({ enum: deliveries }),
    /** The waiting message already has its instruction event. */
    recorded: integer({ mode: "boolean" }).notNull().default(false),
    /** What is known about a steer's native submission. */
    submission: text({ enum: ["attempted", "absent", "uncertain"] }),
    /** Whether the user resent a steer whose delivery was uncertain. */
    resend: integer({ mode: "boolean" }),
    /** The native submission ID of a resent steer. */
    submission_id: text(),
    /** The titles of its attachments, which the queue shows. */
    attachment_titles: text({ mode: "json" }).$type<string[]>(),
    request_id: text(),
    fingerprint: text(),
    accepted_as: text({ enum: ["started", "pending_steer", "queued"] }),
  },
  (t) => [
    primaryKey({ columns: [t.task_key, t.message_id] }),
    index("task_messages_state").on(t.task_key, t.state, t.position),
    // Few messages wait, so reading many tasks finds theirs here.
    index("task_messages_waiting").on(t.task_key).where(waitingOf(t)),
    uniqueIndex("task_messages_request")
      .on(t.task_key, t.sender, t.request_id)
      .where(sql`${t.request_id} is not null`),
  ],
);

/** Whether a message still waits for a turn to take it. */
export const waiting = waitingOf(taskMessages);

const openOf = (t: { status: SQLiteColumn }) =>
  sql<boolean>`${t.status} = 'open'`;

/**
 * One row per question or permission request a worker's turn waited on.
 * `status` is `open` until it is answered, or `dismissed` when its turn ends
 * first. A task has at most one open request.
 */
export const taskInputRequests = sqliteTable(
  "task_input_requests",
  {
    id: text().primaryKey(),
    task_key: integer()
      .notNull()
      .references(() => tasks.key, { onDelete: "cascade" }),
    turn: integer().notNull(),
    kind: text({ enum: ["question", "permission"] }).notNull(),
    tool: text().notNull(),
    input: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    presentation: text({ mode: "json" }).$type<InputPresentation>(),
    required_decider: text({ enum: ["user", "parent_agent"] }),
    status: text({ enum: ["open", "approved", "denied", "dismissed"] })
      .notNull()
      .default("open"),
    /** A question's answers. */
    response: text({ mode: "json" }).$type<Record<string, string>>(),
    decided_by: text({ enum: ["user", "parent"] }),
    decided_at: text(),
  },
  (t) => [
    uniqueIndex("task_input_requests_open").on(t.task_key).where(openOf(t)),
    index("task_input_requests_task").on(t.task_key),
  ],
);

/** Whether a request still waits for an answer. */
export const openRequest = openOf(taskInputRequests);
