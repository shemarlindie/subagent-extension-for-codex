import { slashCommand } from "../../../../shared/tasks/conversation/commands.ts";
import {
  checkWaitingLimit,
  WAITING_MESSAGE_LIMIT,
} from "../../../../shared/tasks/conversation/waiting-limit.ts";
import type {
  QueuedMessage,
  Sender,
  Task,
  TaskMessage,
} from "../../../../shared/tasks/model.ts";
import type { Store } from "../storage/store.ts";

/** The queue as `task.queue_changed` records it. */
export function queueSnapshot(t: Task) {
  return {
    queue: t.queue.map((m) => ({
      message_id: m.id,
      message: m.message,
      from: m.from,
    })),
    paused: !!t.queue_paused,
  };
}

type QueueSnapshot = ReturnType<typeof queueSnapshot>;

/** Records the queue when it differs from `before`. Runs inside a transaction. */
export function recordQueueChange(
  store: Store,
  t: Task,
  before: QueueSnapshot,
) {
  const after = queueSnapshot(t);

  if (JSON.stringify(after) !== JSON.stringify(before)) {
    store.event(t, "task.queue_changed", after);
  }
}

/**
 * Saves a task whose queue changed since `before`, with anything `record`
 * changes or adds, then the queue change, in one transaction.
 */
export function commitQueue(
  store: Store,
  t: Task,
  before: QueueSnapshot,
  record?: () => void,
) {
  store.transaction(() => {
    record?.();
    store.save(t);
    recordQueueChange(store, t, before);
  });
}

/** Moves the steers a turn didn't take to the front of the queue. */
export function leaveOver(t: Task) {
  t.queue.unshift(
    ...t.pending_steers.map((m): QueuedMessage => ({
      ...m,
      submission: m.submission === "attempted" ? "uncertain" : undefined,
      delivery: "steer",
      recorded: true,
    })),
  );

  t.pending_steers = [];
}

/**
 * Puts a steer that needs a turn of its own, such as a command, at the front
 * of the queue, after the steers already waiting there so they run in the
 * order they were sent.
 */
export function holdSteer(t: Task, m: TaskMessage) {
  const waiting = t.queue.findIndex((q) => !q.recorded);

  t.queue.splice(waiting === -1 ? t.queue.length : waiting, 0, {
    ...m,
    delivery: "steer",
    recorded: true,
  });
}

/**
 * Adds a sent message to the queue. Any other delivery lands here only when
 * the turn waiting to start can't take it, and is recorded as sent and waits
 * at the front.
 */
export function queueSent(
  store: Store,
  t: Task,
  m: TaskMessage,
  delivery: QueuedMessage["delivery"],
) {
  const before = queueSnapshot(t);

  if (delivery === "queue") {
    t.queue.push({ ...m, delivery });
  } else {
    holdSteer(t, m);
    recordMessage(store, t, m, delivery);
  }

  store.save(t);
  recordQueueChange(store, t, before);
}

/**
 * Takes the pending steers that interrupt and send starts the next turn with.
 * A command needs a turn of its own, so it waits at the front of the queue
 * unless it's all there is.
 */
export function takeSteers(t: Task, commands: boolean) {
  const runs = (m: TaskMessage) => commands && !!slashCommand(m.message);
  const held = t.pending_steers.filter(runs);
  const messages = t.pending_steers.filter((m) => !runs(m));
  const taken = messages.length ? messages : held.splice(0, 1);
  t.pending_steers = held;
  leaveOver(t);

  return taken;
}

export function recordMessage(
  store: Store,
  t: Task,
  m: TaskMessage,
  delivery: QueuedMessage["delivery"],
) {
  store.event(t, "task.instruction", {
    message_id: m.id,
    message: m.message,
    from: m.from,
    delivery,
  });
}

/** Records a queued message as sent, for the turn it starts. */
export function deliverQueued(store: Store, t: Task, m: QueuedMessage) {
  t.next_submission_id = t.steer_decisions?.[m.id]?.submission_id;
  if (!m.recorded) recordMessage(store, t, m, m.delivery);
  store.messages.add(t.id, { id: m.id, message: m.message, from: m.from });
}

/** Marks a task as having its next turn ready to start. */
export function requeue(t: Task) {
  t.status = "queued";
  delete t.error;
  delete t.error_code;
  delete t.completed_at;
}

/** Advances a paused queue in the transaction that authorized its change. */
export function advanceQueue(store: Store, t: Task, busy: boolean) {
  delete t.queue_paused;

  if (
    !t.retry_pending ||
    (t.error_code === "execution_lost" && t.queue.length)
  ) {
    if (busy) return false;
    const next = t.queue.shift();
    if (!next) return false;
    deliverQueued(store, t, next);
  }

  if (t.execution && t.error_code === "turn_reconciliation_held") {
    t.execution.retrying_held_turn = true;
  }

  delete t.retry_pending;
  requeue(t);
  store.event(t, "task.queued");

  return true;
}

function queuedMessage(t: Task, messageId: string) {
  const m = t.queue.find((m) => m.id === messageId);
  if (!m) throw new Error("That message is no longer queued.");

  return m;
}

/**
 * Whether a steer can join the unsent messages of a turn that hasn't
 * started. When the provider runs commands, a command needs the turn to
 * itself. The first turn already carries the task description.
 */
export function joinsUnsent(
  store: Store,
  t: Task,
  message: string,
  commands: boolean,
) {
  const unsent = store.messages.list(t.id, t.instructions_sent);

  return (
    !commands ||
    (!unsent.length && t.turn > 0) ||
    ![message, ...unsent.map((m) => m.message)].some(slashCommand)
  );
}

/**
 * Moves a queued message into the turn's input, recording it exactly once.
 * One a turn waiting to start can't take moves to the front of the queue.
 */
export function steerQueuedMessage(
  store: Store,
  t: Task,
  messageId: string,
  active: boolean,
  commands: boolean,
) {
  if (!["queued", "starting", "running", "waiting"].includes(t.status)) {
    throw new Error("Steer a queued message while the task is busy.");
  }

  if (t.pending_input && !t.execution?.root_finished) {
    throw new Error("The worker is waiting for input, so it can't be steered.");
  }

  const message = queuedMessage(t, messageId);

  if (message.recorded) {
    throw new Error("That steer has already been sent to the worker.");
  }

  if (t.execution?.root_finished) {
    moveQueuedMessage(store, t, messageId, 0);

    return;
  }

  const before = queueSnapshot(t);

  const m: TaskMessage = {
    id: message.id,
    message: message.message,
    from: message.from,
  };

  const held = !active && !joinsUnsent(store, t, m.message, commands);
  t.queue = t.queue.filter((item) => item.id !== messageId);
  if (active) t.pending_steers.push(m);
  if (held) holdSteer(t, m);
  if (!t.queue.length && !t.retry_pending) delete t.queue_paused;

  commitQueue(store, t, before, () => {
    if (!active && !held) store.messages.add(t.id, m);
    recordMessage(store, t, m, "steer");
  });

  return m;
}

/** Changes a queued message's text before it's sent. */
export function editQueuedMessage(
  store: Store,
  t: Task,
  messageId: string,
  message: string,
) {
  const m = queuedMessage(t, messageId);

  if (m.recorded) {
    throw new Error("A steer the worker already has can't be edited.");
  }

  const before = queueSnapshot(t);
  m.message = message;
  commitQueue(store, t, before);
}

/**
 * Moves a queued message to `index` in the queue. Steers the worker already
 * has stay at the front, so nothing moves ahead of them.
 */
export function moveQueuedMessage(
  store: Store,
  t: Task,
  messageId: string,
  index: number,
) {
  const m = queuedMessage(t, messageId);

  if (m.recorded) {
    throw new Error("A steer the worker already has stays at the front.");
  }

  const before = queueSnapshot(t);
  const rest = t.queue.filter((q) => q !== m);
  const first = rest.filter((q) => q.recorded).length;
  rest.splice(Math.min(Math.max(index, first), rest.length), 0, m);
  t.queue = rest;
  commitQueue(store, t, before);
}

/**
 * Removes a queued message before it's sent. The parent agent can remove
 * only messages it queued.
 */
export function removeQueuedMessage(
  store: Store,
  t: Task,
  messageId: string,
  by: Sender,
) {
  const m = queuedMessage(t, messageId);

  if (m.submission === "uncertain") {
    throw new Error("Resolve the message's delivery first.");
  }

  if (by === "parent" && m.from !== "parent") {
    throw new Error("The parent agent can remove only messages it queued.");
  }

  const before = queueSnapshot(t);
  t.queue = t.queue.filter((q) => q !== m);
  if (!t.queue.length && !t.retry_pending) delete t.queue_paused;
  keepRemoved(t, [m]);

  commitQueue(store, t, before, () =>
    store.event(t, "task.message_removed", { message_id: m.id }),
  );
}

/** Removes the listed queued messages, or every one without a list. */
export function clearQueuedMessages(
  store: Store,
  t: Task,
  messageIds?: readonly string[],
) {
  const before = queueSnapshot(t);

  const removed = messageIds
    ? t.queue.filter((m) => messageIds.includes(m.id))
    : t.queue;

  if (removed.some((m) => m.submission === "uncertain")) {
    throw new Error("Resolve the message's delivery first.");
  }

  t.queue = t.queue.filter((m) => !removed.includes(m));
  if (!t.queue.length && !t.retry_pending) delete t.queue_paused;
  keepRemoved(t, removed);

  commitQueue(store, t, before, () => {
    for (const m of removed) {
      store.event(t, "task.message_removed", { message_id: m.id });
    }
  });
}

/** Where a removed queued message goes back. */
export type QueuePlacement = { message_id: string; index: number };

/**
 * Keeps removed queued messages for undo, dropping the oldest past the limit.
 * A full queue cleared at once still fits.
 */
function keepRemoved(t: Task, removed: readonly QueuedMessage[]) {
  t.removed_queue = [...(t.removed_queue ?? []), ...removed].slice(
    -WAITING_MESSAGE_LIMIT,
  );
}

/**
 * Puts removed queued messages back at their places, with the identity,
 * text, sender and steer state they had when removed. Messages the task no
 * longer keeps as removed stay as they are. Restoring never starts a turn: a
 * task that isn't busy keeps its queue paused. Writes `record` adds commit
 * with the queue. Returns whether the queue changed.
 */
export function restoreQueuedMessages(
  store: Store,
  t: Task,
  placements: readonly QueuePlacement[],
  busy: boolean,
  record?: () => void,
) {
  const removed = new Map(t.removed_queue?.map((m) => [m.id, m]));

  const restoring = placements
    .filter((p) => removed.has(p.message_id))
    .toSorted((a, b) => a.index - b.index);

  if (!restoring.length) return false;

  checkWaitingLimit(t, restoring.length);
  const before = queueSnapshot(t);

  for (const { message_id: id, index } of restoring) {
    const m = removed.get(id);
    if (!m) continue;
    removed.delete(id);
    const first = t.queue.filter((q) => q.recorded).length;

    // Steers the worker already has lead the queue.
    const at = m.recorded
      ? Math.min(index, first)
      : Math.min(Math.max(index, first), t.queue.length);

    t.queue.splice(at, 0, m);
  }

  t.removed_queue = [...removed.values()];
  if (!busy) t.queue_paused = true;
  commitQueue(store, t, before, record);

  return true;
}
