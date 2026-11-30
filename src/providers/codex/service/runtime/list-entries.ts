import { z } from "zod";

import type { AppServerClient } from "./app-server-client.ts";

export async function listEntries<T>(
  client: AppServerClient,
  method: string,
  entry: z.ZodType<T>,
  filters?: Record<string, unknown>,
) {
  const page = z.object({
    data: z.array(entry),
    nextCursor: z.string().nullable(),
  });

  const entries: T[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;

  do {
    const result = page.parse(
      await client.request(method, { ...filters, cursor, limit: 100 }),
    );

    entries.push(...result.data);
    cursor = result.nextCursor;

    if (cursor && cursors.has(cursor)) {
      throw new Error("Codex repeated a page for " + method + ".");
    }

    if (cursor) cursors.add(cursor);
  } while (cursor);

  return entries;
}
