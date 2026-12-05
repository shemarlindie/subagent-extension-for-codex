import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { ExecutionLost } from "../../../../core/service/features/providers/run-error.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { baseline } from "../reporting/usage.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import { activeTurns } from "./native-history.ts";
import type { ExecutionState } from "./task-server.ts";
import type { ConnectedTurn } from "./turn-context.ts";

function terminals(client: AppServerClient, threadId: string) {
  return listEntries(
    client,
    "thread/backgroundTerminals/list",
    z.object({ processId: z.string() }),
    { threadId },
  );
}

/** Inspect all loaded threads on the task-private server, including commands left by a finished turn. */
export async function ownedWork(
  client: AppServerClient,
  root: string,
  childrenOnly = false,
) {
  const loaded = await client.loadedThreads();

  if (!loaded.includes(root)) {
    throw new ExecutionLost("The original root is no longer loaded.");
  }

  for (const threadId of loaded) {
    if (childrenOnly && threadId === root) continue;

    if ((await activeTurns(client, threadId)).length) return true;
    if ((await terminals(client, threadId)).length) return true;
  }

  return client.awaitingResponse;
}

/** Keep ownership across follow-ups and recheck native work before committing to retirement. */
export async function awaitRetirement(
  { client, ctx, state }: ConnectedTurn,
  replay: (retiring: boolean) => Promise<void>,
) {
  const { retained, threadId } = state;
  const checkpoint = ctx.execution;

  if (!retained || !threadId) {
    throw new Error("Missing retained execution.");
  }

  let idleSince: number | undefined;
  let version = client.activityVersion;

  for (;;) {
    ctx.signal.throwIfAborted();
    const busy = await ownedWork(client, threadId);
    if (busy || version !== client.activityVersion) idleSince = undefined;
    version = client.activityVersion;
    if (!busy) idleSince ??= performance.now();

    const retiring =
      idleSince !== undefined && performance.now() - idleSince >= 5000;

    await replay(retiring);

    if (retiring) {
      if ((await client.processId()) !== state.owner.pid) {
        throw new ExecutionLost("Codex execution owner changed.");
      }

      if (
        (await ownedWork(client, threadId)) ||
        version !== client.activityVersion
      ) {
        idleSince = undefined;
        continue;
      }
    }

    ctx.signal.throwIfAborted();

    // Folder trust changes the server's launch arguments. Leave the next turn
    // queued for a fresh server while this one finishes its children.
    const { project_trust_from_turn: trustFrom } = optionsForProvider(
      ctx.task.provider_options,
      "codex",
    );

    const next =
      trustFrom !== ctx.task.turn + 1 &&
      checkpoint.nextRoot<ExecutionState>((promptId) => ({
        owner: state.owner,
        policy: state.policy,
        threadId: state.threadId,
        baseline: baseline(ctx.task),
        promptId,
        dispatched: false,
        retained,
        observed: state.observed,
        started: state.started,
        patches: state.patches,
      }));

    if (next) return next;

    if (retiring) {
      retained.retiring = true;
      checkpoint.save(state);

      return;
    }

    await delay(250, undefined, { signal: ctx.signal });
  }
}

/** Stop commands that can still write after their native turn has ended. */
export async function cleanTerminals(client: AppServerClient) {
  for (const threadId of await client.loadedThreads()) {
    if (!(await terminals(client, threadId)).length) continue;
    await client.request("thread/backgroundTerminals/clean", { threadId });

    if ((await terminals(client, threadId)).length) {
      throw new ExecutionLost("Codex still has an active background terminal.");
    }
  }
}
