import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { ExecutionLost, RunError } from "../../providers/run-error.ts";
import type { Provider, TurnOutput } from "../../providers/types.ts";
import { clearPendingInput } from "../input/pending-input.ts";
import type { Store } from "../storage/store.ts";
import type { ActiveTurn } from "./active-turn.ts";
import type { QueueCause } from "./queue-wait.ts";
import {
  advanceAfterTurn,
  commitQueue,
  finishSteers,
  queueSnapshot,
  recordQueueChange,
} from "./queue.ts";
import { endPlan } from "./task-plan.ts";

/**
 * Ends a turn the service lost when it restarted. Steers still inside the
 * provider were lost with it, so they wait at the front of the queue, which
 * pauses as after any interrupt.
 */
export function interruptLostTurn(store: Store, t: Task) {
  t.status = "interrupted";
  clearPendingInput(t);
  t.error = "Service restarted; send a message to continue.";
  delete t.error_code;
  t.completed_at = now();

  commitQueue(store, t, () => {
    finishSteers(t);
    if (t.queue.length) t.queue_paused = true;

    endPlan(store, t);
    store.event(t, "task.interrupted", { reason: "service_restart" });
  });
}

/** The payload of a task's status event once its turn has ended. */
function recordStatusEvent(store: Store, t: Task) {
  if (t.status === "queued" || t.status === "completed") {
    return store.event(t, `task.${t.status}`);
  }

  if (t.status === "interrupted" || t.status === "failed") {
    return store.event(t, `task.${t.status}`, {
      ...(t.error && { error: t.error }),
      ...(t.status === "failed" &&
        t.error_code && { error_code: t.error_code }),
    });
  }

  throw new Error(`Cannot record a turn outcome for task status ${t.status}`);
}

export function recordTurnFailure(
  store: Store,
  a: ActiveTurn,
  caught: unknown,
  recoverable: boolean,
) {
  const t = a.task;
  if (caught instanceof RunError && executionFailure(t, a, caught)) return;

  const signal = a.abort.signal;
  const error: unknown = signal.aborted ? signal.reason : caught;

  if (!a.interrupt && !signal.aborted) {
    logError("task.execution_failed", error, { turn: t.turn });
  }

  if (a.interrupt) {
    t.status = "interrupted";
    delete t.error;
    delete t.error_code;

    return;
  }

  if (t.status === "interrupted") return;
  t.status = "failed";

  t.error ??=
    (error instanceof Error ? error.message : String(error)) || undefined;

  if (error instanceof RunError) t.error_code ??= error.code;

  if (t.error_code === "start_rejected" && t.execution) {
    t.instructions_sent = t.execution.sent_before;
  }

  if (
    recoverable &&
    !t.execution &&
    t.session_id &&
    t.instructions_sent < store.messages.count(t.id)
  ) {
    t.retry_pending = true;
  }
}

/** Keep a turn and its workspace on hold until the user retries or abandons it. */
export function holdReconciliation(
  store: Store,
  t: Task,
  error?: string,
  reply?: ActiveTurn["reply"],
) {
  t.status = "failed";
  t.retry_pending = true;
  t.queue_paused = true;
  t.error_code = "turn_reconciliation_held";
  t.error = error;
  clearPendingInput(t);

  store.transaction(() => {
    if (reply && !t.execution?.root_finished) recordRootReply(store, t, reply);
    store.save(t);
    recordStatusEvent(store, t);
  });
}

/** End a held turn the user abandoned, once its execution has retired. */
export function recordAbandonedTurn(store: Store, t: Task) {
  const end = t.execution?.completed_at ?? Date.now();

  const runtime = t.run_started_at
    ? Math.max(0, end - Date.parse(t.run_started_at))
    : 0;

  t.runtime_ms += runtime;
  delete t.run_started_at;
  t.status = "interrupted";
  t.error = "You abandoned this turn.";
  delete t.error_code;
  delete t.retry_pending;
  clearPendingInput(t);
  t.completed_at = now();
  const before = queueSnapshot(t);

  store.transaction(() => {
    publishTurn(store, t, undefined, {
      turn: t.turn,
      outcome: "interrupted",
      runtime_ms: runtime,
      cost_usd: null,
    });

    delete t.execution;
    delete t.next_submission_id;

    // Keep messages and queue edits made during shutdown.
    finishSteers(t);
    if (t.queue.length) t.queue_paused = true;
    else delete t.queue_paused;
    recordQueueChange(store, t, before);

    store.save(t);
    recordStatusEvent(store, t);
  });
}

/** Write the reply, turn outcome and next queue position in the same transaction. */
export function recordFinishedTurn(
  store: Store,
  a: ActiveTurn,
  begin: number,
  costBefore: number,
  provider: Provider | undefined,
  queued: (cause: QueueCause) => void,
) {
  const t = a.task;

  clearPendingInput(t);

  if (t.error_code === "turn_reconciliation_held" && t.execution) {
    holdReconciliation(store, t, t.error, a.reply);

    return;
  }

  const runtime = finishedRuntime(t, a, begin);
  t.runtime_ms += runtime;
  delete t.run_started_at;
  delete a.sink;

  t.completed_at = now();

  const outcome = t.status as "completed" | "failed" | "interrupted";

  // The turn's end, what follows it and the task's new status commit together.
  store.transaction(() => {
    publishTurn(store, t, a.reply, {
      turn: t.turn,
      outcome,
      runtime_ms: runtime,
      cost_usd:
        provider?.capabilities.cost_budget || a.costReported
          ? (t.cost_usd ?? 0) - costBefore
          : null,
    });

    delete t.execution;
    delete t.next_submission_id;

    advanceAfterTurn(
      store,
      t,
      a.interrupt === "send",
      !!provider?.capabilities.slash_commands,
      queued,
    );

    store.save(t);
    recordStatusEvent(store, t);
  });
}

/** Ownership failures take precedence over a concurrent interrupt or deadline. */
function executionFailure(t: Task, a: ActiveTurn, error: RunError) {
  if (error instanceof ExecutionLost && error.completed) {
    a.reply = rootReply(a, error.completed);
  }

  const lostOwner =
    error.code === "execution_owner_unavailable" ||
    error.code === "execution_lost";

  if (
    t.execution &&
    (error.code === "turn_reconciliation_held" ||
      (lostOwner && t.execution.retrying_held_turn))
  ) {
    t.status = "failed";
    t.error_code = "turn_reconciliation_held";
    t.error = error.message || "The original execution owner is unavailable.";

    return true;
  }

  const unavailable = error.code === "execution_owner_unavailable";
  if (!lostOwner) return false;

  delete a.interrupt;
  t.status = "failed";
  t.queue_paused = true;
  t.retry_pending = true;
  t.error_code = "execution_lost";
  const name = providerMetadata(t.provider)?.displayName ?? "The worker";

  const location =
    t.workspace_strategy === "worktree" ? "worktree" : "repository";

  const reason = unavailable
    ? "The original execution owner is unavailable."
    : name + " exited unexpectedly.";

  t.error = `${reason} A command may still be running in this ${location}.`;

  return true;
}

/** Publish a root once, ending its pinned plan before the turn outcome. */
export function publishTurn(
  store: Store,
  task: Task,
  reply: ActiveTurn["reply"],
  result: EventPayloadMap["task.turn_ended"],
) {
  const published = task.execution?.root_finished;
  if (!published && reply) recordRootReply(store, task, reply);
  endPlan(store, task);
  if (!published) store.event(task, "task.turn_ended", result);
}

/** Record a verified reply once, including after a held turn recorded it. */
function recordRootReply(
  store: Store,
  t: Task,
  reply: NonNullable<ActiveTurn["reply"]>,
) {
  if (
    t.execution?.retrying_held_turn &&
    store.latestEvent(t.id, "agent.reply")?.data.turn === t.turn
  ) {
    return;
  }

  store.event(t, "agent.reply", reply);
}

/** The public reply shared by ordinary and retained root turns. */
export function rootReply(active: ActiveTurn, output: TurnOutput) {
  return {
    text: output.reply,
    turn: active.task.turn,
    wrap_up: (active.task.execution ?? active).wrap_up,
    command_output: output.commandOutput,
  };
}

/** Charge retained work through release, or through the original deadline on timeout. */
function finishedRuntime(task: Task, active: ActiveTurn, begin: number) {
  const start = task.run_started_at ? Date.parse(task.run_started_at) : begin;

  const deadline =
    task.error_code === "runtime_budget_exhausted" && task.execution?.deadline;

  return Math.max(
    0,
    (active.nativeCompletedAt ?? Date.now()) - start,
    deadline ? deadline - start : 0,
  );
}
