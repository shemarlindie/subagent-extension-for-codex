import { dirname } from "node:path";

import type { Provider } from "../../../../core/service/features/providers/types.ts";
import { entryAt } from "../../../../core/service/platform/filesystem/entry-at.ts";
import { cleanTerminals } from "./retained-execution.ts";
import { executionState, TaskServer, waitForExit } from "./task-server.ts";

/** Retire the verified owner of an unverifiable turn, including a shutdown interrupted by restart. */
export async function retireHeldExecution(
  socketRoot: string,
  ...[saved, shutdownRequested, requestShutdown]: Parameters<
    NonNullable<Provider["abandon"]>
  >
) {
  const result = executionState
    .pick({ owner: true, dispatched: true, retirement: true })
    .safeParse(saved);

  if (!result.success || !result.data.dispatched || !result.data.owner.pid) {
    throw new Error("Codex could not verify the saved execution owner.");
  }

  const { key, pid } = result.data.owner;

  const server = new TaskServer(socketRoot, key);

  if (result.data.retirement === "confirmed") return;
  const requested = shutdownRequested || result.data.retirement === "requested";

  if (await entryAt(server.endpoint)) {
    if (!requested) {
      const client = await server.connect(pid);

      try {
        server.verifyListener(pid);
        await cleanTerminals(client);
      } finally {
        await client.close();
      }
    }

    // A restart can interrupt the first request. Codex exits within
    // milliseconds of SIGTERM, so signalling the verified listener again is safe.
    await requestShutdown(async () => server.signalListener(pid));
  } else if (requested || (await entryAt(dirname(server.endpoint)))) {
    // Removing the directory erases the proof of exit, so record the request first.
    if (!shutdownRequested) await requestShutdown(async () => {});
  } else {
    throw new Error("Codex could not verify the original server's shutdown.");
  }

  await waitForExit(pid);
  await server.removeSocketDirectory();
}
