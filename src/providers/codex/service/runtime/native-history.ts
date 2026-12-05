import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import type { AppServerClient } from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import type { ExecutionState } from "./task-server.ts";

export const nativeItem = z.looseObject({
  id: z.string(),
  type: z.string(),
  startedAtMs: z.number().int().nullish(),
  completedAtMs: z.number().int().nullish(),
  clientId: z.string().nullish(),
  phase: z.string().nullish(),
  text: z.string().optional(),
});

export type NativeItem = z.infer<typeof nativeItem>;

/** Join the saved final messages in native item order. */
export function finalAnswer(items: NativeItem[]) {
  return items
    .filter(
      (item) => item.type === "agentMessage" && item.phase === "final_answer",
    )
    .map((item) => item.text)
    .join("\n\n");
}

export function nativeTime(ms: number | null | undefined) {
  return ms == null ? undefined : new Date(ms).toISOString();
}

export function nativeItemKey(
  threadId: unknown,
  turnId: unknown,
  itemId: unknown,
) {
  return JSON.stringify([threadId, turnId, itemId]);
}

export const nativeTurn = z.object({
  id: z.string(),
  status: z.enum(["inProgress", "completed", "failed", "interrupted"]),
  rootTurnId: z.string().nullish(),
  completedAt: z.number().nullish(),
  durationMs: z.number().nullish(),
  error: z.object({ message: z.string() }).nullish(),
});

export type NativeTurn = z.infer<typeof nativeTurn>;

export const threadInfo = z.object({
  id: z.string(),
  path: z.string().nullable(),
  cwd: z.string(),
});

/** Read through the last page before using absence as evidence of non-delivery. */
export async function turnItems(
  client: Pick<AppServerClient, "request">,
  threadId: string,
  turnId: string,
) {
  const entries = await listEntries(
    client,
    "thread/items/list",
    z.object({
      turnId: z.literal(turnId, {
        error: "Codex returned items for another turn.",
      }),
      item: nativeItem,
    }),
    { threadId, turnId },
  );

  return entries.map(({ item }) => item);
}

/** Resume metadata can lag the active turn. Read current statuses without loading items. */
export function listTurns(
  client: Pick<AppServerClient, "request">,
  threadId: string,
) {
  return listEntries(client, "thread/turns/list", nativeTurn, {
    threadId,
    sortDirection: "desc",
    itemsView: "notLoaded",
  });
}

async function findTrackedTurn(
  client: AppServerClient,
  threadId: string,
  turns: NativeTurn[],
  state: ExecutionState,
) {
  if (state.turnId) return turns.find((turn) => turn.id === state.turnId);

  // A lost turn/start reply leaves only the initial prompt's committed identity.
  for (const turn of turns) {
    const items = await turnItems(client, threadId, turn.id);

    if (
      items.some(
        (item) =>
          item.type === "userMessage" && item.clientId === state.promptId,
      )
    ) {
      return turn;
    }
  }

  return undefined;
}

export async function trackedTurn(
  client: AppServerClient,
  threadId: string,
  state: ExecutionState,
) {
  const until = Date.now() + 5000;

  for (;;) {
    const turns = await listTurns(client, threadId);
    const found = await findTrackedTurn(client, threadId, turns, state);
    if (found || state.turnId || Date.now() >= until) return { found, turns };
    // A lost start reply can precede the initial prompt's appearance in history.
    await delay(100);
  }
}
