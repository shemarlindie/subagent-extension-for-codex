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

export const nativeTurn = z.object({
  id: z.string(),
  status: z.enum(["inProgress", "completed", "failed", "interrupted"]),
  completedAt: z.number().nullish(),
  durationMs: z.number().nullish(),
  error: z.object({ message: z.string() }).nullish(),
});

export type NativeTurn = z.infer<typeof nativeTurn>;

export const threadInfo = z.object({
  id: z.string(),
  path: z.string().nullable(),
  cwd: z.string(),
  turns: z.array(nativeTurn),
});

const page = z.object({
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
    const result = page.parse(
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

async function findTrackedTurn(
  client: AppServerClient,
  turns: NativeTurn[],
  state: ExecutionState,
) {
  if (state.turnId) return turns.find((turn) => turn.id === state.turnId);
  if (!state.threadId) return;

  // A lost turn/start reply leaves only the initial prompt's committed identity.
  for (const turn of turns.toReversed()) {
    const items = await turnItems(client, state.threadId, turn.id);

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

/** A resume snapshot can report an active turn as interrupted. Read its live status. */
export async function trackedTurn(
  client: AppServerClient,
  state: ExecutionState,
) {
  const until = Date.now() + 5000;

  for (;;) {
    const { thread } = z.object({ thread: threadInfo }).parse(
      await client.request("thread/read", {
        threadId: state.threadId,
        includeTurns: true,
      }),
    );

    if (thread.id !== state.threadId) {
      throw new Error("Codex returned another thread.");
    }

    const turns = thread.turns;
    const found = await findTrackedTurn(client, turns, state);
    if (found || state.turnId || Date.now() >= until) return { found, turns };
    // A lost start reply can precede the initial prompt's appearance in history.
    await delay(100);
  }
}
