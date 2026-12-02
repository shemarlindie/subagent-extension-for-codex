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

function textPreview(text?: string | null) {
  return text ? { preview: "text" as const, content: replyExcerpt(text) } : {};
}

/** Build a bounded preview from the reported web action's display fields. */
export function webSearchPreview(item: NativeItem) {
  const action = actionFields.safeParse(item.action).data;
  const query = typeof item.query === "string" ? item.query : undefined;

  if (!action) return textPreview(query);

  switch (action.type) {
    case "search":
      return textPreview(
        action.queries?.filter(Boolean).join("\n") || action.query || query,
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
      return textPreview(query);
  }
}
