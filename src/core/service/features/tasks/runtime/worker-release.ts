import { setTimeout as delay } from "node:timers/promises";

import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { ExecutionLost } from "../../providers/run-error.ts";
import type { Control } from "./control.ts";
import { unlockWorker } from "./turn-outcome.ts";

/**
 * Stops the workers that turns left running. Each release retries with
 * backoff until its worker exits, then the task's next turn can start.
 */
export class WorkerReleases {
  /** The wait before the first retry. Each later wait doubles, up to a minute. */
  retryMs = 1000;
  private releasing = new Map<string, Promise<void>>();
  private stopped = new AbortController();

  constructor(private c: Control) {}

  /** Releases the task's locked worker, unless a release is already under way. */
  start(t: Task) {
    if (!t.worker || this.releasing.has(t.id) || this.stopped.signal.aborted) {
      return;
    }

    const release = this.release(t.id, t.owner).finally(() =>
      this.releasing.delete(t.id),
    );

    this.releasing.set(t.id, release);
  }

  /** Stops retrying and waits for the attempts under way. */
  async close() {
    this.stopped.abort();
    await Promise.allSettled(this.releasing.values());
  }

  private async release(id: string, owner: string) {
    for (let wait = this.retryMs; ; wait = Math.min(wait * 2, 60_000)) {
      const t = this.c.store.find(id, owner);
      if (!t?.worker) return;

      try {
        return await this.attempt(t, t.worker);
      } catch (error) {
        logError("task.worker_release_failed", error, { task_id: id });
      }

      try {
        await delay(wait, undefined, { signal: this.stopped.signal });
      } catch {
        return;
      }
    }
  }

  /** Clears the lock once the worker exits. Throws while it may still run. */
  private async attempt(t: Task, lock: NonNullable<Task["worker"]>) {
    const { store } = this.c;
    const provider = this.c.providers.get(t.provider);

    const unlock = (result: Parameters<typeof unlockWorker>[2]) => {
      const current = store.find(t.id, t.owner);
      if (current) unlockWorker(store, current, result);
      void this.c.schedule();
    };

    if (!provider?.release || lock.owner !== this.c.sessionOwner(t.provider)) {
      return unlock({ crash: "The original execution owner is unavailable." });
    }

    try {
      unlock(
        await provider.release(lock.state, (state) => {
          const current = store.get(t.id, t.owner);
          if (!current.worker) throw new Error("The worker lock was cleared.");
          current.worker.state = state;
          store.save(current);
        }),
      );
    } catch (error) {
      if (!(error instanceof ExecutionLost)) throw error;
      const name = providerMetadata(t.provider)?.displayName ?? "The worker";
      unlock({ crash: name + " exited unexpectedly." });
    }
  }
}
