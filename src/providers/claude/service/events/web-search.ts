import { z } from "zod";

import { replyExcerpt } from "../../../../core/shared/tasks/conversation/reply.ts";

type Page = { title: string; url: string };

/**
 * Claude Code's structured WebSearch result. Its strings are the summary that
 * Claude Code's search model wrote about the results. Pages arrive as titles
 * and URLs only.
 */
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

// CommonMark lets any ASCII punctuation be escaped, so plain text shows as written.
const plain = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, "\\$&");

/** A page link followed by its site, such as `example.com`. */
function link({ title, url }: Page) {
  const site = URL.canParse(url)
    ? new URL(url).hostname.replace(/^www\./, "")
    : "";

  return `- [${plain(title)}](<${url}>)${site && ` · ${plain(site)}`}`;
}

/**
 * A bounded Markdown preview of a web search's outcome: the reported summary,
 * then the pages found with their sites. Without a structured result, the
 * result text stands in. The row shows the query from the call's input.
 */
export function webSearchPreview(
  output: unknown,
  resultText: string | undefined,
) {
  const results = searchOutput.safeParse(output).data?.results;

  // The summary comes first, as the preview shows only the start.
  const content = (
    results
      ? [
          ...results.filter((r) => typeof r === "string").map((r) => r.trim()),
          results
            .flatMap((r) => (typeof r === "string" ? [] : r.content))
            .map(link)
            .join("\n"),
        ]
      : [resultText]
  )
    .filter(Boolean)
    .join("\n\n");

  return content
    ? { preview: "markdown" as const, content: replyExcerpt(content) }
    : {};
}
