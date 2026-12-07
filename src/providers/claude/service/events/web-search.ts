import { z } from "zod";

import { replyExcerpt } from "../../../../core/shared/tasks/conversation/reply.ts";

/** Claude Code's structured WebSearch result: its commentary and the pages found. */
const searchOutput = z.object({
  results: z.array(
    z.union([
      z.string(),
      z.object({
        content: z.array(z.object({ title: z.string(), url: z.string() })),
      }),
    ]),
  ),
});

export const isWebSearchTool = (name: string) => name === "WebSearch";

const link = ({ title, url }: { title: string; url: string }) =>
  `- [${title.replace(/[[\]\\]/g, "\\$&")}](<${url}>)`;

/**
 * A bounded Markdown preview of a web search: its query, then the reported
 * commentary and pages. Without a structured result, the result text follows
 * the query.
 */
export function webSearchPreview(
  query: string | undefined,
  output: unknown,
  resultText: string | undefined,
) {
  const results = searchOutput.safeParse(output).data?.results;

  // Commentary comes first, as the preview shows only the start.
  const outcome = results
    ? [
        ...results.filter((r) => typeof r === "string").map((r) => r.trim()),
        results
          .flatMap((r) => (typeof r === "string" ? [] : r.content))
          .map(link)
          .join("\n"),
      ]
    : [resultText];

  return {
    preview: "markdown" as const,
    content: replyExcerpt([query, ...outcome].filter(Boolean).join("\n\n")),
  };
}
