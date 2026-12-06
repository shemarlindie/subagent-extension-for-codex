import { dirname } from "node:path";

import type { Provider } from "../../../../core/service/features/providers/types.ts";
import { entryAt } from "../../../../core/service/platform/filesystem/entry-at.ts";
import {
  ConnectionLost,
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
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
    const client = await server.connect(pid);
    let signalled = false;

    try {
      server.verifyListener(pid);

      // A crash can save the request before its signal is sent, and Codex
      // treats a second SIGTERM as a forced stop of any running turn.
      if (requested) signalled = await draining(client);
      else await cleanTerminals(client);
    } finally {
      await client.close();
    }

    if (!signalled) {
      await requestShutdown(async () => server.signalListener(pid));
    }
  } else if (requested || (await entryAt(dirname(server.endpoint)))) {
    // Removing the directory erases the proof of exit, so record the request first.
    if (!shutdownRequested) await requestShutdown(async () => {});
  } else {
    throw new Error("Codex could not verify the original server's shutdown.");
  }

  await waitForExit(pid);
  await server.removeSocketDirectory();
}

/** Codex refuses new threads once SIGTERM starts its drain, and drops connections as it exits. */
async function draining(client: AppServerClient) {
  try {
    await client.request("thread/start", { ephemeral: true });

    return false;
  } catch (error) {
    if (
      error instanceof ConnectionLost ||
      (error instanceof NativeRequestError &&
        error.message.startsWith("Server is draining"))
    ) {
      return true;
    }

    throw error;
  }
}
