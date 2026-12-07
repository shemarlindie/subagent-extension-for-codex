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
 * The text with each file citation replaced by a `cite` element that names
 * the file and carries its path in `data-path`. Undefined without one.
 */
function splitCitations(text: string): MarkdownNode[] | undefined {
  const nodes: MarkdownNode[] = [];
  let rest = 0;

  for (const match of text.matchAll(FILE_CITATION)) {
    const path = PATH_ATTRIBUTE.exec(match[1] ?? "")?.[1];
    if (!path) continue;

    if (match.index > rest) {
      nodes.push({ type: "text", value: text.slice(rest, match.index) });
    }

    nodes.push({
      type: "text",
      value: fileName(path),
      data: { hName: "cite", hProperties: { dataPath: path } },
    });

    rest = match.index + match[0].length;
  }

  if (rest === 0) return undefined;
  if (rest < text.length) nodes.push({ type: "text", value: text.slice(rest) });

  return nodes;
}

function replaceCitations(node: MarkdownNode) {
  if (!node.children) return;

  node.children = node.children.flatMap((child) => {
    if (child.type === "text") {
      return splitCitations(child.value ?? "") ?? [child];
    }

    replaceCitations(child);

    return [child];
  });
}

/**
 * Renders Codex citation directives in prose. Code keeps them literal, since
 * its text isn't a text node.
 */
export function remarkCodexCitations() {
  return replaceCitations;
}
