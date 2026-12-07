import { z } from "zod";

import { replyExcerpt } from "../../../../core/shared/tasks/conversation/reply.ts";
import type { NativeItem } from "../runtime/native-history.ts";

const actionFields = z.object({
  type: z.string(),
  query: z.string().nullish(),
  queries: z.array(z.string()).nullish(),
  url: z.string().nullish(),
  pattern: z.string().nullish(),
});

const searched = (query?: string | null) => (query ? { input: { query } } : {});

const textPreview = (text: string) => ({
  preview: "text" as const,
  content: replyExcerpt(text),
});

/**
 * Tool fields for a reported web action. A search's queries become its input,
 * which its row shows as it does a command. Page actions get a preview. Codex
 * reports no search results.
 */
export function webActionFields(item: NativeItem) {
  const action = actionFields.safeParse(item.action).data;
  const query = typeof item.query === "string" ? item.query : undefined;

  if (!action) return searched(query);

  switch (action.type) {
    case "search":
      return searched(
        action.queries?.filter(Boolean).join(" · ") || action.query || query,
      );
    case "openPage":
      return textPreview(
        ["Open page", action.url || query].filter(Boolean).join(" · "),
      );
    case "findInPage":
      return {
        ...textPreview(
          action.pattern ? `Find “${action.pattern}”` : "Find in page",
        ),
        ...(action.url && { page_url: replyExcerpt(action.url) }),
      };
    default:
      return searched(query);
  }
}
