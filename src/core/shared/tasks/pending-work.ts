import { busyStatuses, type Task } from "./model.ts";

/** What has to stop before a task can be archived. */
export type PendingWork = {
  /** A turn runs or waits to start. */
  turn: boolean;
  /** The question or permission request waiting for an answer, as text. */
  request?: string;
  /** Messages waiting for a turn, including steers the worker hasn't taken. */
  queued: string[];
};

type PendingWorkTask = Pick<
  Task,
  "status" | "pending_input" | "queue" | "pending_steers"
>;

/** The first question of a request, or its permission description. */
export function requestText(input: NonNullable<Task["pending_input"]>) {
  const questions = input.input.questions;
  const first: unknown = Array.isArray(questions) ? questions[0] : undefined;

  if (first && typeof first === "object" && "question" in first) {
    return String(first.question);
  }

  return input.presentation?.description ?? input.tool;
}

/**
 * The work a task still has: a turn, a request waiting for an answer and
 * waiting messages. Undefined once the task has stopped with nothing waiting.
 * Stopping the turn also dismisses its request.
 */
export function pendingWork(task: PendingWorkTask): PendingWork | undefined {
  const turn = busyStatuses.includes(task.status);
  const queued = [...task.pending_steers, ...task.queue].map((m) => m.message);

  if (!turn && !task.pending_input && !queued.length) return;

  return {
    turn,
    ...(task.pending_input ? { request: requestText(task.pending_input) } : {}),
    queued,
  };
}
