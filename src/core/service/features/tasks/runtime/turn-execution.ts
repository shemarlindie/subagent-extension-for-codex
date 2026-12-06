import { RunError } from "../../providers/run-error.ts";
import type { Provider } from "../../providers/types.ts";
import type { ActiveTurn } from "./active-turn.ts";
import { runtimeDeadline } from "./budget.ts";
import type { Control } from "./control.ts";
import { runContext } from "./run-context.ts";
import { measureTaskWait } from "./timing.ts";
import { clearSession, startTurn, turnPrompt } from "./turn-startup.ts";

/**
 * Runs one turn. A provider that can release its worker gets an execution
 * checkpoint, which the service saves while the turn runs.
 */
export async function runTaskTurn(
  c: Control,
  a: ActiveTurn,
  provider: Provider,
  begin: number,
) {
  const t = a.task;
  const signal = a.abort.signal;
  const sentBefore = t.instructions_sent;

  const newSession = await startTurn(c, t, provider, begin, signal);
  const deadline = runtimeDeadline(t, begin);
  a.armDeadline(deadline);

  const { text: prompt, command } = await turnPrompt(
    c,
    t,
    provider,
    newSession,
    signal,
  );

  if (provider.release) {
    t.execution = {
      turn: t.turn,
      owner: c.sessionOwner(t.provider),
      sent_before: sentBefore,
      deadline,
    };
  }

  t.instructions_sent = c.store.messages.count(t.id);
  c.store.save(t);

  const ctx = runContext(c, a, provider, sentBefore);
  ctx.command = command;

  const run = async () => {
    try {
      return await provider.run(ctx, prompt);
    } catch (error) {
      if (!(error instanceof RunError)) throw error;

      // A refused command is consumed. A later message must not retry it as instructions.
      if (command && error.code === "start_rejected") {
        throw new RunError("command_rejected", error.message);
      }

      if (error.code !== "session_missing" || !provider.release) throw error;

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
