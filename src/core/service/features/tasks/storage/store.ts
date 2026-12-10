import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  max,
  sql,
  type SQL,
} from "drizzle-orm";

import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import type {
  EventType,
  HasNoPayload,
} from "../../../../shared/events/event-types.ts";
import type { Event } from "../../../../shared/events/types.ts";
import { type ReadState } from "../../../../shared/tasks/conversation/unread.ts";
import { type Task } from "../../../../shared/tasks/model.ts";
import type { ReadCompletedPaging } from "../../../../shared/tasks/read-completed-pages.ts";
import { now } from "../../../../shared/time.ts";
import {
  openDatabase,
  type Database,
} from "../../../platform/database/database.ts";
import { chatEvents } from "./chat-events.ts";
import {
  EVENT_PAGE_SIZE,
  insertEvent,
  readEvents,
  readOriginalResponse,
} from "./event-records.ts";
import { EventStorageMetrics } from "./event-storage-metrics.ts";
import { saveOpenRequest } from "./input-requests.ts";
import { MessageStore, saveWaiting } from "./message-store.ts";
import { clearEndedRequests } from "./pending-update-store.ts";
import { publishListeners } from "./publish-listeners.ts";
import { ReadMetrics } from "./read-metrics.ts";
import { events, tasks, taskTurns } from "./schema.ts";
import { encodeTask } from "./stored.ts";
import { registerTaskSearch, taskListRows } from "./task-list-rows.ts";
import {
  listEntries,
  readFields,
  readTasks,
  recordActivity,
  recordTurnEnd,
  taskFilters,
  type TaskFilters,
} from "./task-rows.ts";

// The order tasks were made in breaks ties, as in read completed pages.
const newest = sql`${tasks.created_at} desc, ${tasks.key} desc`;

/**
 * Task and event persistence, and the bus that announces committed changes:
 * `event` for each event, and `change` with the owner whose tasks changed,
 * or no owner when something every owner shares did.
 * Methods taking an owner are the public, owner-checked reads; the others
 * are internal reads for code that already holds the task.
 */
export class Store {
  /** The shared connection, which other features' storage also uses. */
  readonly database: Database;
  readonly messages: MessageStore;
  readonly reads = new ReadMetrics();
  private readonly eventStorage = new EventStorageMetrics();

  /** Restore live task objects if their database transaction rolls back. */
  private rollback?: (() => void)[];
  /** The owners whose tasks the open transaction changed. */
  private changed?: Set<string>;
  /** Distinguishes this process's revisions from a restarted service's. */
  private readonly bootId = randomUUID();
  private revisions = new Map<string, number>();
  private sharedRevision = 0;
  // Long-poll reads each listen while they wait, so there can be many.
  bus = new EventEmitter().setMaxListeners(0);
  constructor(path: string) {
    this.database = openDatabase(path);
    registerTaskSearch(this.database);
    this.messages = new MessageStore(this.database);
  }

  beginEventStorage(taskId: string, turn: number) {
    return this.eventStorage.begin(taskId, turn);
  }

  private get orm() {
    return this.database.orm;
  }

  /** Commits a write in its own transaction, or as part of the open one. */
  recordEffect<T>(write: () => T): T {
    return this.rollback ? write() : this.transaction(write);
  }

  /** A nested task change rolls back with its outer write. A snapshot can preserve unsaved fields. */
  taskTransaction<T>(task: Task, write: () => T, before?: Task): T {
    if (!this.rollback) {
      return this.transaction(() => this.taskTransaction(task, write, before));
    }

    this.rollback.push(() => {
      const saved = before ?? this.get(task.id, task.owner);

      for (const key of Object.keys(task) as (keyof Task)[]) {
        if (!(key in saved)) delete task[key];
      }

      Object.assign(task, saved);
    });

    return write();
  }

  /**
   * Runs `fn` in one transaction, so the task state and events it writes
   * commit together. Listeners hear its events only after the commit; on a
   * rollback they hear nothing, and saved tasks get back their `updated_at`.
   */
  transaction<T>(fn: () => T): T {
    const rollback: (() => void)[] = [];

    return this.database.transaction(
      () => {
        this.rollback = rollback;
        this.changed = new Set();

        try {
          return fn();
        } finally {
          // Close before commit notifications, so listeners can open their own transaction.
          this.rollback = undefined;
          this.changed = undefined;
        }
      },
      () => {
        for (const restore of rollback.reverse()) restore();
      },
    );
  }

  /**
   * Writes a task's state, with its waiting messages and open request. Every
   * task state change goes through here, so it also clears the parent's updates
   * for requests other than `pending_input`.
   */
  save(t: Task): void {
    // The task and its request cleanup commit together.
    if (!this.rollback) return this.transaction(() => this.save(t));

    const updated_at = now();
    const { task: row, turnState } = encodeTask({ ...t, updated_at });

    this.orm
      .insert(tasks)
      .values(row)
      .onConflictDoUpdate({
        target: tasks.id,
        set: {
          status: row.status,
          conversation_id: row.conversation_id,
          repository: row.repository,
          current_turn: row.current_turn,
          queue_paused: row.queue_paused,
          retry_pending: row.retry_pending,
          body: row.body,
        },
      })
      .run();

    // A task that hasn't started a turn has no turn state.
    if (row.current_turn > 0) {
      this.orm
        .insert(taskTurns)
        .values({ task_id: row.id, turn: row.current_turn, ...turnState })
        .onConflictDoUpdate({
          target: [taskTurns.task_id, taskTurns.turn],
          set: turnState,
        })
        .run();
    }

    saveWaiting(this.orm, t);
    saveOpenRequest(this.orm, t);
    clearEndedRequests(this.orm, t);
    const previous = t.updated_at;

    this.rollback.push(() => {
      t.updated_at = previous;
    });

    t.updated_at = updated_at;
    this.markChanged(t.owner);
  }

  /**
   * Deletes a task. Its events and pending forms
   * reference it and are deleted with it, and the service's database returns
   * their space to the file system.
   */
  delete(id: string, owner: string) {
    const removed = this.orm
      .delete(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.owner, owner)))
      .run();

    if (!removed.changes) throw new Error("Task not found");
    this.database.client.exec("PRAGMA incremental_vacuum");

    this.markChanged(owner);
  }

  /**
   * Announces `change` for an owner once the open transaction commits, once
   * per transaction however many writes it holds; at once outside one.
   * Other task storage built on this connection announces its writes here.
   */
  markChanged(owner: string) {
    const changed = this.changed;

    if (!changed) {
      this.announce([owner]);

      return;
    }

    if (!changed.size) this.database.afterCommit(() => this.announce(changed));
    changed.add(owner);
  }

  private announce(owners: Iterable<string>) {
    for (const owner of owners) {
      this.revisions.set(owner, (this.revisions.get(owner) ?? 0) + 1);
      this.publish("change", owner);
    }
  }

  /**
   * Announces a change every owner's panel shows, such as the project list
   * or the service draining for an update.
   */
  sharedChanged() {
    this.sharedRevision++;
    this.publish("change", undefined);
  }

  /**
   * A token for the state of an owner's tasks and what every owner shares,
   * `bootId:count`. It differs whenever either has changed, including across
   * a restart, and the count only grows within a boot.
   */
  revision(owner: string) {
    const count = (this.revisions.get(owner) ?? 0) + this.sharedRevision;

    return `${this.bootId}:${count}`;
  }

  /** Metadata for task lists. Panel rows also carry their read marks. */
  list(owner: string, filters: TaskFilters, withRead = false) {
    return this.reads.rows("task_list", () =>
      listEntries(this.orm, owner, filters, newest, withRead),
    );
  }

  /**
   * The IDs and read completed counts of an owner's task list, as
   * `taskListRows` describes.
   */
  taskList(
    owner: string,
    filters: Omit<TaskFilters, "include">,
    include?: readonly string[],
    paging?: ReadCompletedPaging,
  ) {
    return taskListRows(this.orm, owner, filters, include, paging);
  }

  /** Every owner's tasks, optionally for one project, newest first. */
  all(repository?: string): Task[] {
    return readTasks(
      this.orm,
      repository === undefined ? undefined : eq(tasks.repository, repository),
      newest,
    );
  }

  /** An owner's newest task in a conversation. */
  latestInConversation(owner: string, conversation: string): Task | undefined {
    return readTasks(
      this.orm,
      taskFilters(owner, { conversation }),
      newest,
      1,
    )[0];
  }

  /** Every owner's tasks with one of `statuses`, oldest first. */
  withStatus(statuses: readonly Task["status"][]): Task[] {
    return readTasks(
      this.orm,
      inArray(tasks.status, statuses),
      asc(tasks.created_at),
    );
  }

  get(id: string, owner: string): Task {
    const task = this.find(id, owner);
    if (!task) throw new Error("Task not found");

    return task;
  }

  /** An owner's task, or undefined when it has none with this id. */
  find(
    id: string,
    owner: string,
    archived?: TaskFilters["archived"],
  ): Task | undefined {
    return readTasks(
      this.orm,
      and(eq(tasks.id, id), taskFilters(owner, { archived })),
    )[0];
  }

  event<K extends EventType, D extends EventPayloadMap[K] = EventPayloadMap[K]>(
    t: Task,
    type: K,
    ...args: HasNoPayload<EventPayloadMap[K]> extends true
      ? [data?: D, occurredAt?: string]
      : [data: D, occurredAt?: string]
  ): Event {
    const data = (args[0] ?? {}) as Record<string, unknown>;

    return this.writeEvent(t, type, data, args[1]);
  }

  /** Records a provider-owned event through the explicit opaque extension path. */
  eventOpaque(
    t: Task,
    type: string,
    data: Record<string, unknown> = {},
    occurredAt?: string,
  ): Event {
    return this.writeEvent(t, type, data, occurredAt);
  }

  /** Records receipt time separately from the optional native UTC timestamp. */
  private writeEvent(
    t: Task,
    type: string,
    data: Record<string, unknown>,
    occurredAt?: string,
  ): Event {
    // An event and the rows `insertEvent` adds for it commit together.
    if (!this.rollback) {
      return this.transaction(() => this.writeEvent(t, type, data, occurredAt));
    }

    const e = insertEvent(
      this.database,
      this.eventStorage,
      t.id,
      type,
      data,
      occurredAt,
    );

    recordActivity(this.orm, t.id, e.id, type, data);
    recordTurnEnd(this.orm, t, e);

    this.database.afterCommit(() => this.publish("event", e, t.owner));
    this.markChanged(t.owner);

    return e;
  }

  /** Isolate listener failures after commit so consumers can still catch up. */
  private publish(name: "event" | "change", ...args: unknown[]) {
    publishListeners(this.bus, name, args);
  }

  events(id: string, owner: string, after = 0): Event[] {
    this.get(id, owner);

    return readEvents(this.orm, id, gt(events.id, after), EVENT_PAGE_SIZE);
  }

  /** Resolves an original response after checking task ownership. */
  originalResponse(id: string, owner: string, responseRef: string) {
    this.get(id, owner);

    return readOriginalResponse(this.database, id, responseRef);
  }

  /**
   * What the owner has read of a task: whether it has a reply, outcome or
   * request they haven't read, and the newest event they had read.
   */
  readState(id: string): ReadState {
    const state = this.orm
      .select(readFields)
      .from(tasks)
      .where(eq(tasks.id, id))
      .get();

    if (!state) throw new Error("Task not found");

    return state;
  }

  /**
   * Records that the owner has read a task through event `through`, or its
   * newest event without one. It never moves back, never passes the newest
   * event and clears the task's unread mark.
   */
  markRead(t: Task, through?: number) {
    const newest = this.lastEventId(t.id);
    const read = Math.min(through ?? newest, newest);

    this.mark(t, false, sql`max(${tasks.last_read_event_id}, ${read})`);
  }

  /** Marks a task unread from this event, even when it moves the read point back. */
  markUnreadFrom(t: Task, from: number) {
    this.mark(t, false, Math.min(from - 1, this.lastEventId(t.id)));
  }

  /** Marks a task unread while keeping its existing read position. */
  markUnread(t: Task) {
    this.mark(t, true);
  }

  private mark(t: Task, unread: boolean, through?: number | SQL) {
    this.recordEffect(() => {
      this.orm
        .update(tasks)
        .set({ marked_unread: unread, last_read_event_id: through })
        .where(eq(tasks.id, t.id))
        .run();

      this.markChanged(t.owner);
    });
  }

  /** The id of a task's `task.turn_ended` event for a turn; absent until it ends. */
  turnEnded(id: string, turn: number): number | undefined {
    return (
      this.orm
        .select({ id: taskTurns.ended_event_id })
        .from(taskTurns)
        .where(and(eq(taskTurns.task_id, id), eq(taskTurns.turn, turn)))
        .get()?.id ?? undefined
    );
  }

  /** A task's first event after `after` with one of `types`. */
  nextEventOfType(id: string, after: number, types: string[]) {
    return this.orm
      .select({ id: events.id, type: events.type })
      .from(events)
      .where(
        and(
          eq(events.task_id, id),
          gt(events.id, after),
          inArray(events.type, types),
        ),
      )
      .orderBy(events.id)
      .limit(1)
      .get();
  }

  recentEvents(id: string, owner: string): Event[] {
    this.get(id, owner);

    return readEvents(this.orm, id, undefined, 200, [
      desc(events.id),
    ]).reverse();
  }

  /** The id of the latest event, or of a task's latest one; 0 before any. */
  lastEventId(id?: string): number {
    const row = this.orm
      .select({ id: max(events.id) })
      .from(events)
      .where(id === undefined ? undefined : eq(events.task_id, id))
      .get();

    return row?.id ?? 0;
  }

  /** A task's latest event of a type, such as its latest `agent.reply`. */
  latestEvent(id: string, type: string): Event | undefined {
    return readEvents(this.orm, id, eq(events.type, type), 1, [
      desc(events.id),
    ])[0];
  }

  /** The `agent.visual` event that recorded a published file. */
  visualEvent(id: string, file: string): Event | undefined {
    return readEvents(
      this.orm,
      id,
      and(
        eq(events.type, "agent.visual"),
        eq(sql`json_extract(${events.data}, '$.file')`, file),
      ),
      1,
    )[0];
  }

  /** How many versions of a visual the task has recorded. */
  visualVersions(id: string, visual: number): number {
    return (
      this.orm
        .select({ count: count() })
        .from(events)
        .where(
          and(
            eq(events.task_id, id),
            eq(events.type, "agent.visual"),
            eq(sql`json_extract(${events.data}, '$.visual')`, visual),
          ),
        )
        .get()?.count ?? 0
    );
  }

  /** Every event of the given types for a task, in order, with no page limit. */
  eventsOfTypes(id: string, types: string[]): Event[] {
    return readEvents(this.orm, id, inArray(events.type, types));
  }

  /** The events Chat shows, in order, or none when none is newer than `after`. */
  chatEvents(id: string, after = 0): Event[] {
    return this.reads.rows("chat", () => chatEvents(this.orm, id, after));
  }

  /** A task's Chat events of `types`, in order, for its conversation. */
  conversationEvents(id: string, types: readonly string[]): Event[] {
    return chatEvents(this.orm, id, 0, types);
  }

  close() {
    this.reads.flush();
    this.database.close();
  }
}
