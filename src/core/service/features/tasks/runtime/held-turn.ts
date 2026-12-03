import type { Control } from "./control.ts";
import { leaveOver, queueSnapshot, recordQueueChange } from "./queue.ts";
import { holdReconciliation, recordFinishedTurn } from "./turn-outcome.ts";

/** Release a held workspace only after the provider retires the saved execution. */
export async function abandonHeldTurn(
  c: Control,
  owner: string,
  id: string,
  turn: number,
) {
  const task = c.store.get(id, owner);
  const saved = task.execution;
  const shutdownRequested = task.error_code === "turn_abandonment_pending";

  if (
    task.status !== "failed" ||
    (!shutdownRequested && task.error_code !== "turn_reconciliation_held") ||
    task.turn !== turn ||
    saved?.turn !== turn ||
    c.active.has(id)
  ) {
    throw new Error("That turn is no longer held for recovery.");
  }

  if (c.worktreeChanges.has(id)) {
    throw new Error("The saved turn is being abandoned.");
  }

  const provider = c.providers.get(task.provider);

  if (
    !provider?.abandon ||
    saved.owner !== c.sessionOwner(task.provider) ||
    !saved.state
  ) {
    throw new Error("The original execution owner could not be verified.");
  }

  const retire = provider.abandon.bind(provider, saved.state);

  return c.worktreeChanges.run(id, async () => {
    await retire(shutdownRequested, async (signal) => {
      const current = c.store.get(id, owner);
      current.error_code = "turn_abandonment_pending";
      delete current.error;

      c.store.transaction(() => {
        c.store.save(current);

        if (!shutdownRequested) {
          c.store.event(current, "task.control_requested", {
            status: "interrupted",
          });
        }
      });

      try {
        await signal();
      } catch (error) {
        // A refused request leaves retry available. Preserve intervening queue edits.
        holdReconciliation(
          c.store,
          c.store.get(id, owner),
          error instanceof Error ? error.message : String(error),
        );

        throw error;
      }
    });

    // Preserve messages and queue edits made during shutdown.
    const current = c.store.get(id, owner);
    const before = queueSnapshot(current);

    const runtime = current.run_started_at
      ? Math.max(0, Date.now() - Date.parse(current.run_started_at))
      : 0;

    current.status = "interrupted";
    current.error = "You abandoned this turn.";
    delete current.error_code;
    delete current.retry_pending;

    recordFinishedTurn(
      c.store,
      current,
      {},
      { runtime, costBefore: 0, costKnown: false },
      () => {
        leaveOver(current);
        if (current.queue.length) current.queue_paused = true;
        else delete current.queue_paused;
        recordQueueChange(c.store, current, before);
      },
    );

    return current;
  });
}
