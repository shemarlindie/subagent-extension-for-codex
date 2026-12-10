import { and, eq, isNotNull, isNull, max, type SQL } from "drizzle-orm";

import type {
  QueuedMessage,
  Sender,
  Task,
  TaskMessage,
} from "../../../../shared/tasks/model.ts";
import type { Database } from "../../../platform/database/database.ts";
import { taskKey, taskMessages, tasks, waiting } from "./schema.ts";

type MessageRow = typeof taskMessages.$inferSelect;

type Orm = Database["orm"];

/** How a send was accepted, which a retry of it returns. */
export type SendState = NonNullable<MessageRow["accepted_as"]>;

/** The messages a task is holding, as its `queue` and `pending_steers`. */
type Waiting = Pick<Task, "queue" | "pending_steers">;

function decodeMessage(row: MessageRow): TaskMessage {
  return {
    id: row.message_id,
    message: row.message,
    from: row.sender,
    ...(row.submission && { submission: row.submission }),
    ...(row.attachment_titles && { attachment_titles: row.attachment_titles }),
  };
}

const decodeQueued = (row: MessageRow): QueuedMessage => ({
  ...decodeMessage(row),
  delivery: row.delivery ?? "queue",
  ...(row.recorded && { recorded: true }),
});

/** The waiting messages of the tasks matching `where`, by task. */
export function readWaiting(orm: Orm, where: SQL | undefined) {
  const byTask = new Map<string, Waiting>();

  const rows = orm
    .select({ taskId: tasks.id, message: taskMessages })
    .from(taskMessages)
    .innerJoin(tasks, eq(tasks.key, taskMessages.task_key))
    .where(and(waiting, where))
    .orderBy(taskMessages.position)
    .all();

  for (const { taskId, message } of rows) {
    const held = byTask.get(taskId) ?? {
      queue: [],
      pending_steers: [],
    };

    if (message.state === "queued") held.queue.push(decodeQueued(message));
    else held.pending_steers.push(decodeMessage(message));
    byTask.set(taskId, held);
  }

  return byTask;
}

/** The columns of a steer sent into the running turn, which has its instruction event. */
const steerColumns = (m: TaskMessage, position: number) => ({
  state: "steering" as const,
  position,
  message: m.message,
  delivery: "steer" as const,
  recorded: true,
  submission: m.submission ?? null,
});

const queueColumns = (m: QueuedMessage, position: number) => ({
  ...steerColumns(m, position),
  state: "queued" as const,
  delivery: m.delivery,
  recorded: m.recorded === true,
});

/**
 * Writes the rows of a task's waiting messages that changed. A message leaves
 * them only through `MessageStore.deliver`, `remove` or `decide`.
 */
export function saveWaiting(orm: Orm, t: Task) {
  const stored = new Map(
    orm
      .select()
      .from(taskMessages)
      .where(and(eq(taskMessages.task_key, taskKey(t.id)), waiting))
      .all()
      .map((row) => [row.message_id, row]),
  );

  const save = (
    m: TaskMessage,
    columns: ReturnType<typeof steerColumns | typeof queueColumns>,
  ) => {
    const row = stored.get(m.id);
    const keys = Object.keys(columns) as (keyof typeof columns)[];
    if (row && keys.every((key) => row[key] === columns[key])) return;

    orm
      .insert(taskMessages)
      .values({
        task_key: taskKey(t.id),
        message_id: m.id,
        sender: m.from,
        attachment_titles: m.attachment_titles,
        ...columns,
      })
      .onConflictDoUpdate({
        target: [taskMessages.task_key, taskMessages.message_id],
        set: columns,
      })
      .run();
  };

  for (const [position, m] of t.pending_steers.entries()) {
    save(m, steerColumns(m, position));
  }

  for (const [position, m] of t.queue.entries()) {
    save(m, queueColumns(m, position));
  }
}

/**
 * Every message sent to a task. `Store.save` writes the ones that wait, and
 * these methods move them on. Each write belongs in the transaction that
 * saves the task, so a rollback undoes both.
 */
export class MessageStore {
  constructor(private database: Database) {}

  private get orm() {
    return this.database.orm;
  }

  private row(taskId: string, messageId: string) {
    return and(
      eq(taskMessages.task_key, taskKey(taskId)),
      eq(taskMessages.message_id, messageId),
    );
  }

  /** The next position after a task's messages in `state`. */
  private next(taskId: string, state: MessageRow["state"]) {
    const last = this.orm
      .select({ position: max(taskMessages.position) })
      .from(taskMessages)
      .where(
        and(
          eq(taskMessages.task_key, taskKey(taskId)),
          eq(taskMessages.state, state),
        ),
      )
      .get()?.position;

    return (last ?? -1) + 1;
  }

  /**
   * Gives messages to the worker, after the ones it already has. `turn` is
   * the running turn when its session has them now. Without one they go with
   * the next prompt.
   */
  deliver(taskId: string, messages: readonly TaskMessage[], turn?: number) {
    let position = this.next(taskId, "delivered");

    for (const m of messages) {
      const columns = {
        state: "delivered" as const,
        position: position++,
        turn,
      };

      this.orm
        .insert(taskMessages)
        .values({
          task_key: taskKey(taskId),
          message_id: m.id,
          message: m.message,
          sender: m.from,
          attachment_titles: m.attachment_titles,
          ...columns,
        })
        .onConflictDoUpdate({
          target: [taskMessages.task_key, taskMessages.message_id],
          set: columns,
        })
        .run();
    }
  }

  /** The delivered messages the worker's session hasn't received, in order. */
  unsent(taskId: string): TaskMessage[] {
    return this.orm
      .select()
      .from(taskMessages)
      .where(this.unsentRows(taskId))
      .orderBy(taskMessages.position)
      .all()
      .map(decodeMessage);
  }

  private unsentRows(taskId: string) {
    return and(
      eq(taskMessages.task_key, taskKey(taskId)),
      eq(taskMessages.state, "delivered"),
      isNull(taskMessages.turn),
    );
  }

  /** Records that the session received the unsent messages in this turn. */
  received(taskId: string, turn: number) {
    this.orm
      .update(taskMessages)
      .set({ turn })
      .where(this.unsentRows(taskId))
      .run();
  }

  /** Records that the session never got this turn's messages, so they are unsent again. */
  held(taskId: string, turn: number) {
    this.orm
      .update(taskMessages)
      .set({ turn: null })
      .where(
        and(
          eq(taskMessages.task_key, taskKey(taskId)),
          eq(taskMessages.turn, turn),
        ),
      )
      .run();
  }

  /** Every message given to the worker, in order, with the turn whose session received it. */
  delivered(taskId: string) {
    return this.orm
      .select()
      .from(taskMessages)
      .where(
        and(
          eq(taskMessages.task_key, taskKey(taskId)),
          eq(taskMessages.state, "delivered"),
        ),
      )
      .orderBy(taskMessages.position)
      .all()
      .map((row) => ({ ...decodeMessage(row), turn: row.turn ?? undefined }));
  }

  /** Records how a send with a request ID was accepted. */
  accept(
    taskId: string,
    messageId: string,
    receipt: {
      request_id: string;
      fingerprint: string;
      accepted_as: SendState;
    },
  ) {
    this.orm
      .update(taskMessages)
      .set(receipt)
      .where(this.row(taskId, messageId))
      .run();
  }

  /** The message an earlier send with this request ID was accepted as. */
  receipt(taskId: string, sender: Sender, requestId: string) {
    const row = this.orm
      .select({
        message_id: taskMessages.message_id,
        fingerprint: taskMessages.fingerprint,
        state: taskMessages.accepted_as,
      })
      .from(taskMessages)
      .where(
        and(
          eq(taskMessages.task_key, taskKey(taskId)),
          eq(taskMessages.sender, sender),
          eq(taskMessages.request_id, requestId),
        ),
      )
      .get();

    if (!row) return;
    const { message_id, fingerprint, state } = row;

    if (!fingerprint || !state) {
      throw new Error(`Invalid stored send receipt for task ${taskId}`);
    }

    return { message_id, fingerprint, state };
  }

  /** Takes messages out of the queue, keeping them for the user's undo. */
  remove(taskId: string, messages: readonly TaskMessage[]) {
    let position = this.next(taskId, "removed");

    for (const m of messages) {
      this.orm
        .update(taskMessages)
        .set({ state: "removed", position: position++ })
        .where(this.row(taskId, m.id))
        .run();
    }
  }

  /** The messages removed from the queue that can go back, by id. */
  removed(taskId: string) {
    const rows = this.orm
      .select()
      .from(taskMessages)
      .where(
        and(
          eq(taskMessages.task_key, taskKey(taskId)),
          eq(taskMessages.state, "removed"),
        ),
      )
      .all();

    return new Map(
      rows
        // The user declined to resend these.
        .filter((row) => row.resend !== false)
        .map((row) => [row.message_id, decodeQueued(row)]),
    );
  }

  /** Whether the user already decided about a steer's uncertain delivery. */
  decided(taskId: string, messageId: string) {
    const row = this.orm
      .select({ resend: taskMessages.resend })
      .from(taskMessages)
      .where(this.row(taskId, messageId))
      .get();

    return !!row && row.resend !== null;
  }

  /** Records the user's decision: resend it as `submissionId`, or drop it. */
  decide(taskId: string, messageId: string, submissionId: string | undefined) {
    this.orm
      .update(taskMessages)
      .set(
        submissionId
          ? { resend: true, submission_id: submissionId }
          : { resend: false, state: "removed" },
      )
      .where(this.row(taskId, messageId))
      .run();
  }

  /** The native submission ID of the resent steer that the next prompt carries. */
  submissionId(taskId: string) {
    return (
      this.orm
        .select({ id: taskMessages.submission_id })
        .from(taskMessages)
        .where(
          and(this.unsentRows(taskId), isNotNull(taskMessages.submission_id)),
        )
        .get()?.id ?? undefined
    );
  }
}
