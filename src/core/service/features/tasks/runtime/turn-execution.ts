import { RunError } from "../../providers/run-error.ts";
import type { Provider } from "../../providers/types.ts";
import type { ActiveTurn } from "./active-turn.ts";
import { runtimeDeadline } from "./budget.ts";
import type { Control } from "./control.ts";
import { runContext } from "./run-context.ts";
import { measureTaskWait } from "./timing.ts";
import { clearSession, startTurn, turnPrompt } from "./turn-startup.ts";

/** Recovered turns retain their input cursor, edits, and original deadline. */
export async function runTaskTurn(
  c: Control,
  a: ActiveTurn,
  provider: Provider,
  begin: number,
) {
  const t = a.task;
  const recovery = t.execution;
  const signal = a.abort.signal;
  let prompt = "";
  let command: string | undefined;
  const sentBefore = recovery?.sent_before ?? t.instructions_sent;

  if (!recovery) {
    const newSession = await startTurn(c, t, provider, begin, signal);
    const deadline = runtimeDeadline(t, begin);
    a.armDeadline(deadline);

    ({ text: prompt, command } = await turnPrompt(
      c,
      t,
      provider,
      newSession,
      signal,
    ));

    if (provider.recover) {
      t.execution = {
        turn: t.turn,
        owner: c.sessionOwner(t.provider),
        sent_before: sentBefore,
        deadline,
      };
    }

    t.instructions_sent = c.store.messages.count(t.id);
    c.store.save(t);
  }

  const ctx = runContext(c, a, provider, sentBefore);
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
      if (!(error instanceof RunError)) throw error;

      // A refused command is consumed. A later message must not retry it as instructions.
      if (command && error.code === "start_rejected") {
        throw new RunError("command_rejected", error.message);
      }

      if (error.code !== "session_missing" || !provider.recover) throw error;

      delete t.retry_pending;

      if (command) {
        t.instructions_sent = c.store.messages.count(t.id);
        throw new RunError("command_needs_session");
      }

      clearSession(t);
      const fallback = c.prompts.sessionPrompt(t);
      t.instructions_sent = c.store.messages.count(t.id);

      c.store.transaction(() => {
        c.store.save(t);

        c.store.event(t, "task.session_started", {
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
