import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import { entryAt } from "../../../../core/service/platform/filesystem/entry-at.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { promptReceived } from "./native-history.ts";
import { cleanTerminals } from "./retained-execution.ts";
import { settleTurns } from "./settle-turns.ts";
import {
  serverRunning,
  type ExecutionState,
  type TaskServer,
} from "./task-server.ts";

/** What stopping a server records as it goes. */
export interface StopRecord {
  /** Saves execution state changes before they take effect. */
  update(changes: Partial<ExecutionState>): void;
  /** Records a retained child's late activity, while a turn can still show it. */
  replayChildren?(client: AppServerClient): Promise<void>;
}

/**
 * Stops the server with at most one SIGTERM. Ending its turns first lets that
 * signal exit at once and end their commands. A clean exit is what proves
 * the workspace safe, so a failure to end the turns is only logged. A server
 * still running after a failed stop throws `shutdown_unconfirmed`, and any
 * other failure is an `ExecutionLost`.
 */
export async function stopServer(
  server: TaskServer,
  state: ExecutionState,
  record: StopRecord,
  client?: AppServerClient,
  ownershipLost = false,
) {
  // An interrupted root can leave children running until the server retires.
  const root =
    !ownershipLost &&
    (state.retained ||
      (state.dispatched && state.outcome?.status !== "completed")) &&
    state.threadId;

  try {
    if (
      root &&
      !state.signalled &&
      (client || (await entryAt(server.endpoint)))
    ) {
      try {
        client ??= await server.connect(state.owner.pid);
        await endTurns(client, state, record, root);
      } catch (error) {
        logError("provider.turn_stop_failed", error, { thread_id: root });
      }
    }

    await server.retire(state.owner.pid, {
      client,
      signalled: state.signalled,
      signalling: () => record.update({ signalled: true }),
    });
  } catch (cause) {
    if (state.owner.pid !== undefined && serverRunning(state.owner.pid)) {
      throw new RunError(
        "shutdown_unconfirmed",
        "Codex is still running, so the next turn waits until it exits.",
      );
    }

    throw new ExecutionLost(String(cause));
  }
}

/** Interrupts the server's turns and records what a lost turn left behind. */
async function endTurns(
  client: AppServerClient,
  state: ExecutionState,
  record: StopRecord,
  root: string,
) {
  // A root with an outcome has finished.
  await settleTurns(client, state.outcome ? root : undefined);

  // A lost start reply leaves the prompt's delivery unknown. Ask Codex.
  if (
    state.dispatched &&
    !state.turnId &&
    !state.manualCompact &&
    !(await promptReceived(client, root, state.promptId))
  ) {
    record.update({ dispatched: false });
  }

  if (state.policy.effective?.subagents) await cleanTerminals(client);

  if (state.retained && !state.retained.retiring) {
    await record.replayChildren?.(client);
  }
}
