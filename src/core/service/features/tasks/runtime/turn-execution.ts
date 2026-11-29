import type { Task } from "../../../../shared/tasks/model.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Provider, RunContext } from "../../providers/types.ts";
import { remainingRuntime } from "./budget.ts";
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
  let sentBefore = t.instructions_sent;

  if (recovery) {
    sentBefore = recovery.sent_before;
    a.reattached = () => arm(recovery.deadline);
  } else {
    const newSession = await startTurn(startup, t, provider, begin, signal);
    const remaining = remainingRuntime(t);
    const deadline = Number.isFinite(remaining) ? begin + remaining : null;
    arm(deadline);
    prompt = await turnPrompt(startup, t, provider, newSession, signal);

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
      if (!(
        error instanceof RunError &&
        error.code === "session_missing" &&
        provider.recover
      )) {
        throw error;
      }

      if (startup.prompts.unsentCommand(t, provider)) {
        delete t.retry_pending;
        t.instructions_sent = startup.store.messages.count(t.id);
        throw new RunError("command_needs_session");
      }

      delete t.retry_pending;
      delete t.session_id;
      delete t.session_state_ref;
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
