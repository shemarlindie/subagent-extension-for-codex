import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import type { WrapUp } from "../../../../shared/tasks/wrap-up-contract.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { ExecutionLost, RunError } from "../../providers/run-error.ts";
import type { Steer, TurnOutput } from "../../providers/types.ts";
import type { PendingInput } from "../input/pending-input.ts";
import type { Store } from "../storage/store.ts";
import { runtimeSpent } from "./budget.ts";
import type { QueueCause } from "./queue-wait.ts";
import {
  commitQueue,
  deliverQueued,
  leaveOver,
  queueSnapshot,
  recordQueueChange,
  requeue,
  takeSteers,
} from "./queue.ts";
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
  clearDeadline?: () => void;
  costReported?: true;
  reply?: EventPayloadMap["agent.reply"];
  abort: AbortController;
  done: Promise<void>;
}

/** Preserve a verified reply once, including when cleanup keeps the turn on hold. */
export function recordRootReply(
  store: Store,
  t: Task,
  reply: NonNullable<Active["reply"]>,
) {
  if (
    t.execution?.retrying_held_turn &&
    store.latestEvent(t.id, "agent.reply")?.data.turn === t.turn
  ) {
    return;
  }

  store.event(t, "agent.reply", reply);
}

export function holdReconciliation(
  store: Store,
  t: Task,
  error?: string,
  reply?: Active["reply"],
) {
  t.status = "failed";
  t.retry_pending = true;
  t.queue_paused = true;
  t.error_code = "turn_reconciliation_held";
  t.error = error;
  delete t.pending_input;
  delete t.waiting_reason;

  store.transaction(() => {
    if (reply && !t.execution?.root_finished) recordRootReply(store, t, reply);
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
  if (caught instanceof RunError && executionFailure(t, a, caught)) return;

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
    recoverable &&
    !t.execution &&
    t.session_id &&
    t.instructions_sent < store.messages.count(t.id)
  ) {
    t.retry_pending = true;
  }
}

/** Write the reply, turn outcome and next queue position in the same transaction. */
export function recordFinishedTurn(
  store: Store,
  t: Task,
  a: Pick<Active, "sink" | "stopStatus" | "reply" | "costReported">,
  turn: { runtime: number; costBefore: number; costKnown: boolean },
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
    const published = t.execution?.root_finished;
    if (!published && a.reply) recordRootReply(store, t, a.reply);
    delete t.execution;
    delete t.next_submission_id;
    // A plan with steps left ends inside its turn, before the outcome row.
    endPlan(store, t);

    if (!published) {
      store.event(t, "task.turn_ended", {
        turn: t.turn,
        outcome,
        runtime_ms: turn.runtime,
        cost_usd:
          turn.costKnown || a.costReported
            ? (t.cost_usd ?? 0) - turn.costBefore
            : null,
      });
    }

    end(outcome);
    store.save(t);
    recordStatusEvent(store, t);
  });
}

/** Ownership failures take precedence over a concurrent interrupt or deadline. */
function executionFailure(t: Task, a: Active, error: RunError) {
  if (error instanceof ExecutionLost && error.completedReply !== undefined) {
    a.reply = { text: error.completedReply, turn: t.turn };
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

  delete a.stopStatus;
  delete a.sendPending;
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

/** Advance eligible messages in the same transaction as their previous turn's outcome. */
export function advanceAfterTurn(
  store: Store,
  t: Task,
  outcome: "completed" | "failed" | "interrupted",
  sendPending: boolean | undefined,
  runsCommands: boolean,
  queued: (cause: QueueCause) => void,
) {
  const before = queueSnapshot(t);

  if (
    runtimeSpent(t) ||
    t.pending_steers.some((m) => m.submission === "attempted")
  ) {
    t.queue_paused = true;
    sendPending = false;
  }

  if (sendPending && t.pending_steers.length) {
    store.messages.add(t.id, ...takeSteers(t, runsCommands));
    requeue(t);
    queued("interrupt_send");
  } else {
    leaveOver(t);

    if (outcome !== "completed") {
      if (t.queue.length) t.queue_paused = true;
    } else if (!t.queue_paused) {
      const next = t.queue.shift();

      if (next) {
        deliverQueued(store, t, next);
        requeue(t);
        queued("queued_message");
      }
    }
  }

  recordQueueChange(store, t, before);
}

/** The public reply shared by ordinary and retained root turns. */
export function rootReply(task: Task, active: Active, output: TurnOutput) {
  return {
    text: output.reply,
    turn: task.turn,
    wrap_up: active.wrapUp,
    command_output: output.commandOutput,
  };
}

/** Charge retained work through release, or through the original deadline on timeout. */
export function finishedRuntime(task: Task, active: Active, begin: number) {
  const start = task.run_started_at ? Date.parse(task.run_started_at) : begin;

  const deadline =
    task.error_code === "runtime_budget_exhausted" && task.execution?.deadline;

  return Math.max(
    0,
    (active.nativeCompletedAt ?? Date.now()) - start,
    deadline ? deadline - start : 0,
  );
}
