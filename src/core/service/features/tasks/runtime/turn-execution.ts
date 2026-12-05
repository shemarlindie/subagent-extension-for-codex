import type { Task } from "../../../../shared/tasks/model.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Provider, RunContext } from "../../providers/types.ts";
import type { Store } from "../storage/store.ts";
import { runtimeDeadline } from "./budget.ts";
import { measureTaskWait } from "./timing.ts";
import type { Active } from "./turn-outcome.ts";
import {
  startTurn,
  turnPrompt,
  type TurnStartupContext,
} from "./turn-startup.ts";

/** Recovered turns retain their input cursor, edits, and original deadline. */
export async function runTaskTurn(
  startup: TurnStartupContext,
  t: Task,
  a: Active,
  provider: Provider,
  begin: number,
  arm: (deadline: number | null) => void,
  context: (sentBefore: number) => RunContext,
) {
  const recovery = t.execution;
  const signal = a.abort.signal;
  let prompt = "";
  let command: string | undefined;
  let sentBefore = t.instructions_sent;

  if (recovery) {
    sentBefore = recovery.sent_before;
    a.reattached = () => arm(recovery.deadline);
  } else {
    const newSession = await startTurn(startup, t, provider, begin, signal);
    const deadline = runtimeDeadline(t, begin);
    arm(deadline);

    ({ text: prompt, command } = await turnPrompt(
      startup,
      t,
      provider,
      newSession,
      signal,
    ));

    if (provider.recover) {
      t.execution = {
        turn: t.turn,
        owner: startup.ownerWorker,
        sent_before: sentBefore,
        deadline,
      };
    }

    t.instructions_sent = startup.store.messages.count(t.id);
    startup.store.save(t);
  }

  const ctx = context(sentBefore);
  ctx.command = command;

  const run = async () => {
    if (recovery) {
      if (!recovery.state || !provider.recover) {
        ctx.promptHeld();
        throw new RunError(
          "prompt_held",
          "The service stopped before the worker started.",
        );
      }

      return provider.recover(ctx, recovery.state);
    }

    try {
      return await provider.run(ctx, prompt);
    } catch (error) {
      // A refused command is consumed. A later message must not retry it as instructions.
      if (
        command &&
        error instanceof RunError &&
        error.code === "start_rejected"
      ) {
        throw new RunError("command_rejected", error.message);
      }

      if (!(
        error instanceof RunError &&
        error.code === "session_missing" &&
        provider.recover
      )) {
        throw error;
      }

      if (command) {
        delete t.retry_pending;
        t.instructions_sent = startup.store.messages.count(t.id);
        throw new RunError("command_needs_session");
      }

      delete t.retry_pending;
      delete t.session_id;
      delete t.session_state_ref;
      delete t.session_deletion_version;
      delete t.session_cost_usd;
      const fallback = startup.prompts.sessionPrompt(t);
      t.instructions_sent = startup.store.messages.count(t.id);

      startup.store.transaction(() => {
        startup.store.save(t);

        startup.store.event(t, "task.session_started", {
          reason: "session_unavailable",
        });
      });

      return provider.run(ctx, fallback);
    }
  };

  return measureTaskWait("provider_run", { task_id: t.id, turn: t.turn }, run, {
    signal,
    end: () => ({ input_wait_ms: a.input.waitedMs }),
  });
}

/** Arm once per connected turn, including the first verified reattachment. */
export function turnDeadline(a: Active, store: Store) {
  let timer: NodeJS.Timeout | undefined;
  a.clearDeadline = () => clearTimeout(timer);

  const expire = () => a.abort.abort(new RunError("runtime_budget_exhausted"));
  if (a.task.execution?.runtime_expired) expire();

  return (deadline: number | null) => {
    if (deadline === null || timer || a.abort.signal.aborted) return;

    const wait = () => {
      // A retained follow-up may have committed a higher or unlimited budget.
      const current = a.task.execution ? a.task.execution.deadline : deadline;
      if (current === null) return;
      const remaining = current - Date.now();

      if (remaining <= 0) {
        if (a.task.execution) {
          a.task.execution.runtime_expired = true;

          try {
            store.save(a.task);
          } catch (error) {
            logError("task.deadline_save_failed", error, { turn: a.task.turn });
          }
        }

        expire();
      } else {
        timer = setTimeout(wait, Math.min(remaining, 2_147_483_647));
      }
    };

    wait();
  };
}
