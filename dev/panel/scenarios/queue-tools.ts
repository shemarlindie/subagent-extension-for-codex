import { SendRejectedError } from "../../../src/core/shared/tasks/conversation/send-errors.ts";
import { checkWaitingLimit } from "../../../src/core/shared/tasks/conversation/waiting-limit.ts";
import type {
  Delivery,
  QueuedMessage,
  Task,
  TaskMessage,
} from "../../../src/core/shared/tasks/model.ts";
import { composerMode } from "../../../src/panel/features/tasks/chat/chat-model.ts";

/** Queue tools the browser fixtures answer by changing the task in memory. */
export const PREVIEW_QUEUE_TOOLS = [
  "app_send_message",
  "app_resolve_steer_delivery",
  "app_steer_queued_message",
  "app_edit_queued_message",
  "app_move_queued_message",
  "app_remove_queued_message",
  "app_clear_queue",
  "app_restore_queued_messages",
];

/** Removed messages by ID, standing in for the task's `removed_queue`. */
const removed = new Map<string, QueuedMessage>();

/** Removes queued messages, remembering them for undo. */
function removeQueued(task: Task, gone: QueuedMessage[]) {
  for (const m of gone) removed.set(m.id, { ...m });
  task.queue = task.queue.filter((m) => !gone.includes(m));
  if (!task.queue.length) delete task.queue_paused;
}

/** Puts removed messages back at their places, as the service does. */
function restoreQueued(task: Task, args: Record<string, unknown>) {
  const placements = (args.messages as { message_id: string; index: number }[])
    .flatMap(({ message_id: id, index }) => {
      const m = removed.get(id);

      const queued = [...task.queue, ...task.pending_steers].some(
        (q) => q.id === id,
      );

      return m && !queued ? [{ id, m, index }] : [];
    })
    .toSorted((a, b) => a.index - b.index);

  checkWaitingLimit(task, placements.length);

  for (const { id, m, index } of placements) {
    const first = task.queue.filter((q) => q.recorded).length;

    task.queue.splice(
      m.recorded
        ? Math.min(index, first)
        : Math.min(Math.max(index, first), task.queue.length),
      0,
      m,
    );

    removed.delete(id);
  }

  // The preview never runs a turn, so an idle task's queue stays paused.
  if (placements.length && composerMode(task) === "idle") {
    task.queue_paused = true;
  }

  return task;
}

/**
 * Applies a queue tool to a fixture task with the service's rules, so
 * queued and steered messages, reordering, edits, removals and their undo
 * show until the preview reloads. Steers stay pending, since no worker takes
 * them. Anything that would start or stop a turn (a send to an idle task, an
 * interrupt, a resume) stays preview-only.
 */
export function previewQueueTool(
  task: Task | undefined,
  name: string,
  args: Record<string, unknown>,
) {
  if (!task) throw new Error("Task not found");
  if (name === "app_send_message") return previewSend(task, args);

  if (name === "app_restore_queued_messages") return restoreQueued(task, args);

  if (name === "app_clear_queue") {
    const ids = args.message_ids as string[] | undefined;

    removeQueued(
      task,
      task.queue.filter((m) => !ids || ids.includes(m.id)),
    );

    return task;
  }

  const message = task.queue.find((m) => m.id === args.message_id);
  if (!message) throw new Error("That message is no longer queued.");

  if (
    name === "app_resolve_steer_delivery" &&
    message.submission === "uncertain"
  ) {
    if (args.resend) delete message.submission;
    else task.queue = task.queue.filter((m) => m.id !== message.id);

    return task;
  }

  if (name === "app_steer_queued_message") {
    if (message.recorded) {
      throw new Error("That steer has already been sent to the worker.");
    }

    if (composerMode(task) !== "busy") {
      throw new Error(
        "Steer a queued message while the task is busy and accepts input.",
      );
    }

    task.queue = task.queue.filter((m) => m !== message);
    if (!task.queue.length) delete task.queue_paused;

    task.pending_steers.push({
      id: message.id,
      message: message.message,
      from: message.from,
    });
  } else if (name === "app_edit_queued_message") {
    if (message.recorded) {
      throw new Error("A steer the worker already has can't be edited.");
    }

    message.message = String(args.message);
  } else if (name === "app_move_queued_message") {
    if (message.recorded) {
      throw new Error("A steer the worker already has stays at the front.");
    }

    const rest = task.queue.filter((m) => m !== message);
    const first = rest.filter((m) => m.recorded).length;

    rest.splice(
      Math.min(Math.max(Number(args.index), first), rest.length),
      0,
      message,
    );

    task.queue = rest;
  } else {
    removeQueued(task, [message]);
  }

  return task;
}

let sent = 0;

function previewSend(task: Task, args: Record<string, unknown>) {
  const delivery = (args.delivery ?? "steer") as Delivery;
  const mode = composerMode(task);

  if (mode === "idle" || delivery === "interrupt") {
    throw new Error(
      "Design preview only. No worker or service action was executed.",
    );
  }

  if (mode === "input" && delivery === "steer") {
    throw new Error(
      "The worker is waiting for input, so it can't be steered. Answer its request, or queue the message.",
    );
  }

  try {
    checkWaitingLimit(task, 1);
  } catch (error) {
    throw new SendRejectedError((error as Error).message);
  }

  const message: TaskMessage = {
    id: `msg_preview_sent_${++sent}`,
    message: String(args.message),
    from: "user",
  };

  if (delivery === "queue") task.queue.push({ ...message, delivery });
  else task.pending_steers.push(message);

  return {
    message_id: message.id,
    state: delivery === "queue" ? "queued" : "started",
    status: task.status,
  };
}
