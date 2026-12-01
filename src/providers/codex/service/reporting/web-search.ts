import { z } from "zod";

import type { NativeItem } from "../runtime/native-history.ts";

const actionFields = z.object({
  type: z.string(),
  query: z.string().nullish(),
  queries: z.array(z.string()).nullish(),
  url: z.string().nullish(),
  pattern: z.string().nullish(),
});

/** Describe the reported action using only its display fields. */
export function webSearchDetail(item: NativeItem) {
  const action = actionFields.safeParse(item.action).data;
  const query = typeof item.query === "string" ? item.query : undefined;

  if (!action) return query;

  switch (action.type) {
    case "search":
      return (
        action.queries?.filter(Boolean).join("\n") || action.query || query
      );
    case "openPage":
      return ["Open page", action.url || query].filter(Boolean).join(" · ");
    case "findInPage":
      return ["Find in page", action.pattern, action.url]
        .filter(Boolean)
        .join(" · ");
    default:
      return query;
  }
}
