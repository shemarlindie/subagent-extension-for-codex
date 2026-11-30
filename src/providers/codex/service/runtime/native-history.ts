import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import type { AppServerClient } from "./app-server-client.ts";
import type { ExecutionState } from "./task-server.ts";

export const nativeItem = z.looseObject({
  id: z.string(),
  type: z.string(),
  clientId: z.string().nullish(),
  phase: z.string().nullish(),
  text: z.string().optional(),
});

export type NativeItem = z.infer<typeof nativeItem>;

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

const itemPage = z.object({
  data: z.array(z.object({ turnId: z.string(), item: nativeItem })),
  nextCursor: z.string().nullable(),
});

/** Read through the last page before using absence as evidence of non-delivery. */
export async function turnItems(
  client: AppServerClient,
  threadId: string,
  turnId: string,
) {
  const items: NativeItem[] = [];
  let cursor: string | null = null;

  do {
    const result = itemPage.parse(
      await client.request("thread/items/list", {
        threadId,
        turnId,
        cursor,
        limit: 100,
      }),
    );

    for (const entry of result.data) {
      if (entry.turnId !== turnId) {
        throw new Error("Codex returned items for another turn.");
      }

      items.push(entry.item);
    }

    cursor = result.nextCursor;
  } while (cursor);

  return items;
}

const turnPage = z.object({
  data: z.array(nativeTurn),
  nextCursor: z.string().nullable(),
});

/** Resume metadata can lag the active turn. Read current statuses without loading items. */
export async function listTurns(client: AppServerClient, threadId: string) {
  const turns: NativeTurn[] = [];
  let cursor: string | null = null;

  do {
    const result = turnPage.parse(
      await client.request("thread/turns/list", {
        threadId,
        cursor,
        limit: 100,
        sortDirection: "desc",
        itemsView: "notLoaded",
      }),
    );

    turns.push(...result.data);
    cursor = result.nextCursor;
  } while (cursor);

  return turns;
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
