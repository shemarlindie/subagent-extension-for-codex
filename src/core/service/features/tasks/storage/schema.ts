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
 * One row per task. `id` is the task's identity. `key` numbers tasks in the
 * order they were made: it breaks ties in creation time, and it is the rowid
 * of the `task_search` full-text index, which `VACUUM` keeps. `owner` scopes
 * every lookup. `current_turn` counts the turns started, including the
 * running one, and its `task_turns` row holds that turn's state. The JSON
 * `body` holds the task's other fields.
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
    body: text().notNull(),
    archived_at: text(),
    archive_cleaned_at: text(),
    pin_position: integer(),
    last_read_event_id: integer().notNull().default(0),
    marked_unread: integer({ mode: "boolean" }).notNull().default(false),
    last_activity_event_id: integer().notNull().default(0),
    turn_blocked_on_owner: integer(),
    current_turn: integer().notNull().default(0),
  },
  (t) => [
    index("tasks_list").on(
      t.owner,
      archivedOf(t),
      attentionOf(t),
      t.pin_position,
      t.repository,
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
    task_id: text()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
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
    index("events_task").on(t.task_id, t.id),
    index("events_task_service_turn")
      .on(t.task_id, serviceTurn, t.id)
      .where(sql`${serviceTurn} is not null`),
    index("events_task_type").on(t.task_id, t.type, t.id),
    index("events_task_chat").on(t.task_id, t.chat, t.id),
    index("events_task_occurred").on(
      t.task_id,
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
    task_id: text()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    /**
     * The request of an `agent.input_required` update. `Store.save` deletes
     * the row once the task's `pending_input` is another request or none.
     */
    request_id: text(),
  },
  (t) => [index("task_pending_updates_request").on(t.task_id, t.request_id)],
);

/**
 * One row per turn a task started. Saving the task writes its current turn's
 * state. Appending the turn's `task.turn_ended` event, `ended_event_id`,
 * writes how it ended. A turn lost to a service restart has no end.
 */
export const taskTurns = sqliteTable(
  "task_turns",
  {
    task_id: text()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    turn: integer().notNull(),
    /** Null when the turn failed before its worker started. */
    started_at: text(),
    plan: text({ mode: "json" }).$type<TaskPlan>(),
    root_finished_at: text(),
    sent_before_turn: integer(),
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
  (t) => [primaryKey({ columns: [t.task_id, t.turn] })],
);

/**
 * The messages each task's worker has received or is about to, in the order
 * it gets them. The task's `instructions_sent` counts those its session has.
 */
export const taskMessages = sqliteTable(
  "task_messages",
  {
    task_id: text()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    message_id: text().notNull(),
    message: text().notNull(),
    sender: text({ enum: ["user", "parent"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.task_id, t.seq] })],
);

/** Accepted send receipts share the message transaction and survive restart. */
export const sendReceipts = sqliteTable(
  "task_send_receipts",
  {
    owner: text().notNull(),
    task_id: text()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    sender: text().notNull(),
    request_id: text().notNull(),
    fingerprint: text().notNull(),
    message_id: text().notNull(),
    state: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.owner, t.task_id, t.sender, t.request_id] }),
  ],
);
