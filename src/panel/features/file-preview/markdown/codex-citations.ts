import { fileName } from "../file-format.ts";

/** The parts of a Markdown syntax tree node the plugin reads or writes. */
type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
};

/**
 * A Codex file citation, `:codex-file-citation{path="…" purpose="source"}`,
 * which Codex leaves in reply text. Quoted attribute values may hold braces.
 */
const FILE_CITATION = /:codex-file-citation\{((?:\s*[\w-]+="[^"]*")*)\s*\}/g;

const PATH_ATTRIBUTE = /(?:^|\s)path="([^"]+)"/;

/**
 * A private-use marker such as `U+E200 cite U+E202 turn0search3 U+E201`.
 * Codex's web tool labels results with these, and replies sometimes leak them
 * despite instructions to cite with links. An unclosed marker runs to the end
 * of the text, as at the end of a streaming draft.
 */
const PRIVATE_MARKER = /\uE200[^\uE201]*(?:\uE201|$)/g;

/** Keep literal citation paths separate from the surrounding Markdown. */
export function citationParts(text: string) {
  const parts: (string | { path: string })[] = [];
  const value = text.replace(PRIVATE_MARKER, "");
  let rest = 0;

  for (const match of value.matchAll(FILE_CITATION)) {
    const path = PATH_ATTRIBUTE.exec(match[1] ?? "")?.[1];
    if (!path) continue;
    if (match.index > rest) parts.push(value.slice(rest, match.index));
    parts.push({ path });
    rest = match.index + match[0].length;
  }

  if (!parts.length || rest < value.length) parts.push(value.slice(rest));

  return parts;
}

function replaceCitations(node: MarkdownNode) {
  if (!node.children) return;

  node.children = node.children.flatMap((child): MarkdownNode[] => {
    if (child.type !== "text") {
      replaceCitations(child);

      return [child];
    }

    return citationParts(child.value ?? "").map((part) =>
      typeof part === "string"
        ? { ...child, value: part }
        : {
            type: "text",
            value: fileName(part.path),
            data: { hName: "cite", hProperties: { dataPath: part.path } },
          },
    );
  });
}

/**
 * Renders Codex file citation directives in prose and hides private-use
 * markers, which have no source to show. Code keeps both literal, since its
 * text isn't a text node.
 */
export function remarkCodexCitations() {
  return replaceCitations;
}
