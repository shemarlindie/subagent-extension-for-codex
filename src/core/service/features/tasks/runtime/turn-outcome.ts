import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import { busyStatuses, type Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Provider, TurnOutput } from "../../providers/types.ts";
import { clearPendingInput } from "../input/pending-input.ts";
import type { Store } from "../storage/store.ts";
import type { ActiveTurn } from "./active-turn.ts";
import type { QueueCause } from "./queue-wait.ts";
import { advanceAfterTurn } from "./queue.ts";
import { endPlan } from "./task-plan.ts";

/**
 * Ends a turn the service lost when it restarted. A root whose reply was
 * published completes, and its queue goes on. Any other turn is interrupted.
 * Steers still inside the provider were lost with it, so they wait at the
 * front of the queue, which pauses as after any interrupt. A worker the turn
 * may have left running stays locked until the service stops it.
 */
export function endLostTurn(
  store: Store,
  t: Task,
  runsCommands: boolean,
  queued: (cause: QueueCause) => void,
) {
  const execution = t.execution;
  clearPendingInput(t);
  delete t.error;
  delete t.error_code;
  t.completed_at = now();

  if (execution?.root_finished) {
    t.status = "completed";
  } else {
    t.status = "interrupted";
    t.error = "Service restarted; send a message to continue.";
  }

  lockWorker(t);

  store.transaction(() => {
    endPlan(store, t);
    advanceAfterTurn(store, t, false, runsCommands, queued);
    store.save(t);

    if (t.status === "interrupted") {
      store.event(t, "task.interrupted", { reason: "service_restart" });
    } else {
      recordStatusEvent(store, t);
    }
  });
}

/**
 * Moves a finished turn's execution into the task's worker lock, so the
 * service can stop the worker after the turn ends. An execution without saved
 * state never started its worker, so the prompt waits for the next turn.
 */
function lockWorker(t: Task) {
  const execution = t.execution;
  if (!execution) return;
  delete t.execution;
  delete t.next_submission_id;

  if (!execution.state) {
    holdLostPrompt(t, execution.sent_before);
  } else {
    t.worker = {
      owner: execution.owner,
      sent_before: execution.sent_before,
      state: execution.state,
    };
  }
}

/**
 * Clears a task's worker lock once the worker stopped. With `crash`, it
 * exited without a clean shutdown, or this service can't stop it, and the
 * task holds for an explicit retry.
 */
export function unlockWorker(
  store: Store,
  t: Task,
  result: { promptHeld: boolean } | { crash: string },
) {
  const lock = t.worker;
  if (!lock) return;
  delete t.worker;

  store.transaction(() => {
    if ("crash" in result) {
      crashHold(t, result.crash);
      store.save(t);
      recordStatusEvent(store, t);
    } else {
      if (result.promptHeld) holdLostPrompt(t, lock.sent_before);
      store.save(t);
    }
  });
}

/**
 * The worker never received a lost turn's prompt, so the next turn sends it.
 * A task with no turn waiting to start holds it for **Retry turn**.
 */
function holdLostPrompt(t: Task, sentBefore: number) {
  t.instructions_sent = sentBefore;
  if (busyStatuses.includes(t.status)) return;
  t.retry_pending = true;
  const name = providerMetadata(t.provider)?.displayName ?? "The worker";
  t.error = `${name} didn't receive the prompt. Retry the turn to send it.`;
}

/**
 * The worker exited without a clean shutdown, so a command may still run in
 * its workspace. The queue waits for an explicit retry, and removing the
 * worktree needs confirmation.
 */
function crashHold(t: Task, reason: string) {
  t.status = "failed";
  t.queue_paused = true;
  t.retry_pending = true;
  t.error_code = "execution_lost";

  const location =
    t.workspace_strategy === "worktree" ? "worktree" : "repository";

  t.error = `${reason} A command may still be running in this ${location}.`;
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

    if (a.workerRunning) lockWorker(t);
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
  // The worker is still running, so the service stops it after the turn ends.
  if (error.code === "shutdown_unconfirmed" && t.execution) {
    a.workerRunning = true;
    delete t.error_code;

    if (t.execution.root_finished) {
      t.status = "completed";
      delete t.error;
    } else {
      t.status = "interrupted";
      t.error = error.message;
    }

    return true;
  }

  // The provider stopped a turn it lost, as a restart does for Claude.
  if (error.code === "turn_lost") {
    t.status = "interrupted";
    t.error = error.message;
    delete t.error_code;

    return true;
  }

  if (error.code !== "execution_lost") return false;
  delete a.interrupt;
  const name = providerMetadata(t.provider)?.displayName ?? "The worker";
  crashHold(t, name + " exited unexpectedly.");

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
  if (!published && reply) store.event(task, "agent.reply", reply);
  endPlan(store, task);
  if (!published) store.event(task, "task.turn_ended", result);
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
