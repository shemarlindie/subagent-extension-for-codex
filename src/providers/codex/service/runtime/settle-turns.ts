import { setTimeout as delay } from "node:timers/promises";

import { ExecutionLost } from "../../../../core/service/features/providers/run-error.ts";
import { within } from "../../../../core/service/platform/timeout.ts";
import {
  ConnectionLost,
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import { activeTurns } from "./native-history.ts";

/**
 * Interrupts active turns, root and children, on this execution’s private
 * server. Resolves when they have stopped, so a single SIGTERM exits at once.
 * Pass a `finished` root to skip reading its history again.
 */
export async function settleTurns(client: AppServerClient, finished?: string) {
  const until = Date.now() + 10_000;
  const interrupted = new Set<string>();
  const timeout = "Codex could not confirm its turns stopped.";

  const bounded = <T>(read: Promise<T>) =>
    within(read, timeout, Math.max(0, until - Date.now()));

  let quiet = false;

  try {
    for (;;) {
      if (Date.now() >= until) throw new Error(timeout);

      const loaded = (await bounded(client.loadedThreads())).filter(
        (id) => id !== finished,
      );

      if (!loaded.length) return;
      let active = false;

      for (const threadId of loaded) {
        for (const turn of await bounded(activeTurns(client, threadId))) {
          active = true;
          const key = JSON.stringify([threadId, turn.id]);
          if (interrupted.has(key)) continue;

          try {
            await bounded(
              client.request("turn/interrupt", { threadId, turnId: turn.id }),
            );
          } catch (error) {
            // The turn may have finished since the list was read.
            if (!(error instanceof NativeRequestError)) throw error;
          }

          interrupted.add(key);
        }
      }

      // Require two quiet passes because a sibling can wake a thread already checked.
      if (!active && quiet) return;
      quiet = !active;
      if (active) await delay(100);
    }
  } catch (error) {
    if (error instanceof ConnectionLost) throw error;
    throw new ExecutionLost(String(error));
  }
}
