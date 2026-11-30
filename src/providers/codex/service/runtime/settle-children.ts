import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { ExecutionLost } from "../../../../core/service/features/providers/run-error.ts";
import {
  ConnectionLost,
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import { listTurns } from "./native-history.ts";
import { within } from "./protocol-timeout.ts";

/** The private server owns one execution, including child turns missed while disconnected. */
export async function settleChildren(client: AppServerClient, root: string) {
  const until = Date.now() + 10_000;
  const interrupted = new Set<string>();
  const timeout = "Codex could not confirm its child turns stopped.";

  const bounded = <T>(read: Promise<T>) =>
    within(read, timeout, Math.max(0, until - Date.now()));

  let quiet = false;

  try {
    for (;;) {
      if (Date.now() >= until) throw new Error(timeout);

      const loaded = await bounded(
        listEntries(client, "thread/loaded/list", z.string()),
      );

      const children = loaded.filter((id) => id !== root);
      if (!children.length) return;
      let active = false;

      for (const threadId of children) {
        for (const turn of await bounded(listTurns(client, threadId))) {
          if (turn.status !== "inProgress") continue;
          active = true;
          const key = JSON.stringify([threadId, turn.id]);
          if (interrupted.has(key)) continue;

          try {
            await bounded(
              client.request("turn/interrupt", { threadId, turnId: turn.id }),
            );
          } catch (error) {
            // A child can finish between listing and interrupt. Confirm on the next pass.
            if (!(error instanceof NativeRequestError)) throw error;
          }

          interrupted.add(key);
        }
      }

      // An active sibling may have spawned or messaged a child already visited.
      if (!active && quiet) return;
      quiet = !active;
      if (active) await delay(100);
    }
  } catch (error) {
    if (error instanceof ConnectionLost) throw error;
    throw new ExecutionLost(String(error));
  }
}
