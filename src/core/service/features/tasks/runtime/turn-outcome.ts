import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Provider, TurnOutput } from "../../providers/types.ts";
import { clearPendingInput } from "../input/pending-input.ts";
import type { Store } from "../storage/store.ts";
import type { ActiveTurn } from "./active-turn.ts";
import type { QueueCause } from "./queue-wait.ts";
import { advanceAfterTurn, commitQueue, finishSteers } from "./queue.ts";
import { endPlan } from "./task-plan.ts";

/**
 * Ends a turn the service lost when it restarted. A root whose reply was
 * published completes, charged to its reply, and its queue goes on unless that
 * spent the runtime budget. Any other turn is interrupted.
 * Steers still inside the provider were lost with it, so they wait at the
 * front of the queue, which pauses as after any interrupt.
 */
export function endLostTurn(
  store: Store,
  t: Task,
  runsCommands: boolean,
  queued: (cause: QueueCause) => void,
) {
  const finished = t.root_finished_at;
  // A prompt the worker never received goes with the next turn.
  t.instructions_sent = t.sent_before_turn ?? t.instructions_sent;
  delete t.sent_before_turn;
  clearPendingInput(t);
  delete t.error_code;
  delete t.root_finished_at;
  delete t.next_submission_id;
  t.completed_at = now();

  if (finished) {
    t.status = "completed";
    delete t.error;

    if (t.run_started_at) {
      t.runtime_ms += Math.max(
        0,
        Date.parse(finished) - Date.parse(t.run_started_at),
      );
    }

    store.transaction(() => {
      endPlan(store, t);
      advanceAfterTurn(store, t, false, runsCommands, queued);
      store.save(t);
      recordStatusEvent(store, t);
    });

    return;
  }

  t.status = "interrupted";
  t.error = "Service restarted; send a message to continue.";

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
  retainsExecution: boolean,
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

  if (!retainsExecution) return;

  // A rejected start leaves its input for the next follow-up.
  if (t.error_code === "start_rejected") {
    t.instructions_sent = a.sentBefore;

    return;
  }

  // Input the session never received waits for Retry turn.
  if (t.session_id && t.instructions_sent < store.messages.count(t.id)) {
    t.retry_pending = true;
  }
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
  delete t.sent_before_turn;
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

    delete t.root_finished_at;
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

/** A lost or crashed worker takes precedence over a concurrent interrupt or deadline. */
function executionFailure(t: Task, a: ActiveTurn, error: RunError) {
  // The provider stopped a turn it lost, as a restart does for Claude.
  if (error.code === "turn_lost") {
    t.status = "interrupted";
    t.error = error.message;
    delete t.error_code;

    return true;
  }

  if (error.code !== "execution_lost") return false;
  delete a.interrupt;
  t.status = "failed";
  t.queue_paused = true;
  t.retry_pending = true;
  t.error_code = "execution_lost";
  const name = providerMetadata(t.provider)?.displayName ?? "The worker";

  const location =
    t.workspace_strategy === "worktree" ? "worktree" : "repository";

  t.error = `${name} exited unexpectedly. A command may still be running in this ${location}.`;

  return true;
}

/** Publish a root once, ending its pinned plan before the turn outcome. */
export function publishTurn(
  store: Store,
  task: Task,
  reply: ActiveTurn["reply"],
  result: EventPayloadMap["task.turn_ended"],
) {
  const published = task.root_finished_at;
  if (!published && reply) store.event(task, "agent.reply", reply);
  endPlan(store, task);
  if (!published) store.event(task, "task.turn_ended", result);
}

/** The public reply shared by ordinary and retained root turns. */
export function rootReply(active: ActiveTurn, output: TurnOutput) {
  return {
    text: output.reply,
    turn: active.task.turn,
    wrap_up: active.wrap_up,
    command_output: output.commandOutput,
  };
}

/** Charge retained work through release, or through the original deadline on timeout. */
function finishedRuntime(task: Task, active: ActiveTurn, begin: number) {
  const start = task.run_started_at ? Date.parse(task.run_started_at) : begin;

  const deadline =
    task.error_code === "runtime_budget_exhausted" && active.deadline;

  return Math.max(
    0,
    (active.nativeCompletedAt ?? Date.now()) - start,
    deadline ? deadline - start : 0,
  );
}
