import { z } from "zod";

import type { AppServerClient } from "./app-server-client.ts";

export async function* listPages<T>(
  client: Pick<AppServerClient, "request">,
  method: string,
  entry: z.ZodType<T>,
  filters?: Record<string, unknown>,
) {
  const page = z.object({
    data: z.array(entry),
    nextCursor: z.string().nullable(),
  });

  const cursors = new Set<string>();
  let cursor: string | null = null;

  do {
    const result = page.parse(
      await client.request(method, { ...filters, cursor, limit: 100 }),
    );

    yield result.data;
    cursor = result.nextCursor;

    if (cursor && cursors.has(cursor)) {
      throw new Error("Codex repeated a page for " + method + ".");
    }

    if (cursor) cursors.add(cursor);
  } while (cursor);
}

export async function listEntries<T>(
  client: Pick<AppServerClient, "request">,
  method: string,
  entry: z.ZodType<T>,
  filters?: Record<string, unknown>,
) {
  const entries: T[] = [];

  for await (const page of listPages(client, method, entry, filters)) {
    entries.push(...page);
  }

  return entries;
}
