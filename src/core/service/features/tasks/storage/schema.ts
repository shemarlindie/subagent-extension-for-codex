import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** A virtual column holding a field of the task's JSON body. */
const bodyField = (field: string) =>
  text().generatedAlwaysAs(sql.raw(`json_extract(body, '$.${field}')`), {
    mode: "virtual",
  });

/**
 * Tasks keep their state as a JSON body; `owner` scopes every lookup. The
 * body fields that task reads filter and sort on are indexed generated
 * columns.
 *
 * `attention` is 0 for a completed task the owner has read that isn't
 * blocked on them, and 1 otherwise. The store recomputes it with every write
 * to those inputs, so task lists can page read completed tasks by index.
 */
export const tasks = sqliteTable(
  "tasks",
  {
    id: text().primaryKey(),
    owner: text().notNull(),
    body: text().notNull(),
    status: bodyField("status"),
    created_at: bodyField("created_at"),
    conversation_id: bodyField("conversation_id"),
    repository: bodyField("repository"),
    attention: integer().notNull().default(1),
  },
  (t) => [
    index("tasks_owner_newest").on(t.owner, t.created_at, t.id),
    index("tasks_owner_attention").on(
      t.owner,
      t.attention,
      t.repository,
      t.created_at,
      t.id,
    ),
    index("tasks_owner_conversation").on(
      t.owner,
      t.conversation_id,
      t.created_at,
    ),
    index("tasks_status").on(t.status),
  ],
);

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
 * What the user has read of each task: its events through `through`, and
 * whether they marked it unread since. A task without a row has been read
 * through none of its events.
 */
export const taskRead = sqliteTable("task_read", {
  task_id: text()
    .primaryKey()
    .references(() => tasks.id, { onDelete: "cascade" }),
  through: integer().notNull(),
  unread: integer({ mode: "boolean" }).notNull(),
});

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
 * Tasks the user archived to keep them out of the panel's task lists, and
 * when. A task without a row isn't archived. `cleaned_at` records when the
 * archive cleanup ran for this archive.
 */
export const taskArchive = sqliteTable("task_archive", {
  task_id: text()
    .primaryKey()
    .references(() => tasks.id, { onDelete: "cascade" }),
  archived_at: text().notNull(),
  cleaned_at: text(),
});

/**
 * Tasks the user pinned to the top of the panel's task list. An owner's
 * pinned tasks list by ascending `position`, numbered from 0. A task without
 * a row isn't pinned.
 */
export const taskPins = sqliteTable("task_pins", {
  task_id: text()
    .primaryKey()
    .references(() => tasks.id, { onDelete: "cascade" }),
  position: integer().notNull(),
});

/**
 * A stable integer key per task, used as the rowid of the `task_search`
 * full-text index, since a task's own rowid can change on `VACUUM`. The
 * `task-search-index` migration defines the index and the triggers on `tasks`
 * that keep both current.
 */
export const taskSearchKeys = sqliteTable("task_search_keys", {
  key: integer().primaryKey(),
  task_id: text()
    .notNull()
    .unique()
    .references(() => tasks.id, { onDelete: "cascade" }),
});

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
