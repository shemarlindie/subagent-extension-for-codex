import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import type { WrapUp } from "../../../../shared/tasks/wrap-up-contract.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Steer } from "../../providers/types.ts";
import type { PendingInput } from "../input/pending-input.ts";
import type { Store } from "../storage/store.ts";
import { commitQueue, leaveOver, queueSnapshot } from "./queue.ts";
import { endPlan } from "./task-plan.ts";

/**
 * Ends a turn the service lost when it restarted. Steers still inside the
 * provider were lost with it, so they wait at the front of the queue, which
 * pauses as after any interrupt.
 */
export function interruptLostTurn(store: Store, t: Task) {
  t.status = "interrupted";
  delete t.pending_input;
  delete t.waiting_reason;
  t.error = "Service restarted; send a message to continue.";
  delete t.error_code;
  t.completed_at = now();
  const queue = queueSnapshot(t);
  leaveOver(t);
  if (t.queue.length) t.queue_paused = true;

  commitQueue(store, t, queue, () => {
    endPlan(store, t);
    store.event(t, "task.interrupted", { reason: "service_restart" });
  });
}

/** The payload of a task's status event once its turn has ended. */
function recordStatusEvent(store: Store, t: Task) {
  if (t.status === "queued") return store.event(t, "task.queued");

  if (t.status === "completed") {
    return store.event(t, "task.completed");
  }

  if (t.status === "failed") {
    return store.event(t, "task.failed", {
      ...(t.error ? { error: t.error } : {}),
      ...(t.error_code ? { error_code: t.error_code } : {}),
    });
  }

  if (t.status === "interrupted") {
    return store.event(t, "task.interrupted", {
      ...(t.error ? { error: t.error } : {}),
    });
  }

  throw new Error(`Cannot record a turn outcome for task status ${t.status}`);
}

export interface Active {
  /** The task as the turn holds it; changes while it runs go here. */
  task: Task;
  input: PendingInput;
  stopStatus?: "interrupted";
  /** Interrupt and send now: the pending steers start the next turn. */
  sendPending?: boolean;
  /** Where the provider takes steers, once it registers. */
  sink?: (steer: Steer) => boolean;
  /** The worker's wrap-up, for the turn's reply. */
  wrapUp?: WrapUp;
  reconciled?: () => void;
  reattached?: () => void;
  nativeCompletedAt?: number;
  reply?: EventPayloadMap["agent.reply"];
  abort: AbortController;
  done: Promise<void>;
}

export function holdReconciliation(store: Store, t: Task, error?: string) {
  t.status = "failed";
  t.retry_pending = true;
  t.queue_paused = true;
  t.error_code = "turn_reconciliation_held";
  t.error = error;
  delete t.pending_input;
  delete t.waiting_reason;

  store.transaction(() => {
    store.save(t);
    recordStatusEvent(store, t);
  });
}

export function recordTurnFailure(
  store: Store,
  t: Task,
  a: Active,
  caught: unknown,
  recoverable: boolean,
) {
  const signal = a.abort.signal;
  const error: unknown = signal.aborted ? signal.reason : caught;

  if (!a.stopStatus && !signal.aborted) {
    logError("task.execution_failed", error, { turn: t.turn });
  }

  if (a.stopStatus || t.status === "interrupted") return;
  t.status = "failed";

  t.error ??=
    (error instanceof Error ? error.message : String(error)) || undefined;

  if (error instanceof RunError) t.error_code ??= error.code;

  if (t.error_code === "start_rejected" && t.execution) {
    t.instructions_sent = t.execution.sent_before;
  }

  if (
    t.error_code === "turn_reconciliation_held" ||
    (recoverable &&
      !t.execution &&
      t.session_id &&
      t.instructions_sent < store.messages.count(t.id))
  ) {
    t.retry_pending = true;
  }
}

/** Write the reply, turn outcome and next queue position in the same transaction. */
export function recordFinishedTurn(
  store: Store,
  t: Task,
  a: Active,
  turn: { runtime: number; costBefore: number },
  end: (outcome: "completed" | "interrupted" | "failed") => void,
) {
  t.runtime_ms += turn.runtime;
  delete t.run_started_at;
  delete a.sink;

  if (a.stopStatus) {
    t.status = a.stopStatus;
    delete t.error;
    delete t.error_code;
  }

  delete t.pending_input;
  delete t.waiting_reason;
  t.completed_at = now();

  const outcome = t.status as "completed" | "failed" | "interrupted";

  // The turn's end, what follows it and the task's new status commit together.
  store.transaction(() => {
    if (a.reply) store.event(t, "agent.reply", a.reply);
    delete t.execution;
    delete t.next_submission_id;
    // A plan with steps left ends inside its turn, before the outcome row.
    endPlan(store, t);

    store.event(t, "task.turn_ended", {
      turn: t.turn,
      outcome,
      runtime_ms: turn.runtime,
      cost_usd: (t.cost_usd ?? 0) - turn.costBefore,
    });

    end(outcome);
    store.save(t);
    recordStatusEvent(store, t);
  });
}
