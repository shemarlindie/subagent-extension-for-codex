import { z } from "zod";

import type { AppServerClient } from "./app-server-client.ts";
import { listEntries, listPages } from "./list-entries.ts";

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

/** Whether Codex recorded the prompt sent with this client ID, newest first. */
export async function promptReceived(
  client: AppServerClient,
  threadId: string,
  promptId: string,
) {
  for await (const page of listPages(
    client,
    "thread/items/list",
    z.object({ item: nativeItem }),
    { threadId, sortDirection: "desc" },
  )) {
    if (
      page.some(
        ({ item }) => item.type === "userMessage" && item.clientId === promptId,
      )
    ) {
      return true;
    }
  }

  return false;
}
