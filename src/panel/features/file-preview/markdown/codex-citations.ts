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
      const value = (child.value ?? "").replace(PRIVATE_MARKER, "");

      return splitCitations(value) ?? [{ ...child, value }];
    }

    replaceCitations(child);

    return [child];
  });
}

/** Encode a literal path without closing the Markdown target or starting a query or fragment. */
export const markdownPath = (path: string) =>
  encodeURI(path).replace(
    /[?#()]/g,
    (char) => "%" + char.charCodeAt(0).toString(16),
  );

/**
 * Markdown with each file citation as a link to its path, and without private
 * markers, for renderers that take Markdown text.
 */
export const linkCitations = (text: string) =>
  text
    .replace(PRIVATE_MARKER, "")
    .replace(FILE_CITATION, (citation, attributes: string) => {
      const path = PATH_ATTRIBUTE.exec(attributes)?.[1];

      return path ? `[${fileName(path)}](${markdownPath(path)})` : citation;
    });

/**
 * Renders Codex file citation directives in prose and hides private-use
 * markers, which have no source to show. Code keeps both literal, since its
 * text isn't a text node.
 */
export function remarkCodexCitations() {
  return replaceCitations;
}
