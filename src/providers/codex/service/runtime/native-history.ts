import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import { ConnectionLost, type AppServerClient } from "./app-server-client.ts";
import { listEntries, listPages } from "./list-entries.ts";
import type { ExecutionState } from "./task-server.ts";

export const sessionConflict =
  "This session is open in another Codex client. Close it there, then retry.";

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

/** Read every page before deciding that a thread is idle. */
export async function activeTurns(client: AppServerClient, threadId: string) {
  return (await listTurns(client, threadId)).filter(
    (turn) => turn.status === "inProgress",
  );
}

/** Find the server-assigned turn after a lost start reply, newest receipts first. */
async function promptTurn(
  client: AppServerClient,
  threadId: string,
  promptId: string,
) {
  const entry = z.object({ turnId: z.string(), item: nativeItem });

  for await (const page of listPages(client, "thread/items/list", entry, {
    threadId,
    sortDirection: "desc",
  })) {
    const match = page.find(
      ({ item }) => item.type === "userMessage" && item.clientId === promptId,
    );

    if (match) return match.turnId;
  }

  return undefined;
}

/** Recover the original turn only when it is identifiable and no other turn is active. */
export async function reconcileTurn(
  client: AppServerClient,
  threadId: string,
  state: ExecutionState,
) {
  const until = Date.now() + 5000;

  for (;;) {
    let turns: NativeTurn[];
    let id: string | undefined;

    try {
      turns = await listTurns(client, threadId);
      id = state.turnId ?? (await promptTurn(client, threadId, state.promptId));
    } catch (error) {
      if (error instanceof ConnectionLost) throw error;
      throw new RunError(
        "turn_reconciliation_held",
        error instanceof Error
          ? error.message
          : "Codex could not read the original turn.",
      );
    }

    const tracked = turns.find((turn) => turn.id === id);

    if (tracked) {
      if (
        turns.some((turn) => turn.id !== id && turn.status === "inProgress")
      ) {
        throw new RunError("turn_reconciliation_held", sessionConflict);
      }

      return tracked;
    }

    if (state.turnId || Date.now() >= until) {
      throw new RunError(
        "turn_reconciliation_held",
        "Codex has not confirmed the original turn.",
      );
    }

    // A lost start reply can precede the initial prompt's appearance in history.
    await delay(100);
  }
}
