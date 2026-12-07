/** The parts of a hast node this plugin reads and writes. */
type Node = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

/** An empty element after a cut, so a view can tell that it shortened. */
export const CUT_SELECTOR = "[data-cut]";

/**
 * A rehype plugin that keeps the first `maxLength` characters of visible text
 * and drops everything after them. It cuts the rendered tree, so a shortened
 * preview never shows Markdown syntax. A cut ends in an ellipsis inside the
 * text, so code blocks still receive plain text to highlight.
 */
export function rehypeTruncate({ maxLength }: { maxLength: number }) {
  return (tree: Node) => {
    let left = maxLength;

    /** Keeps the node's content up to the limit. Returns whether it cut. */
    const visit = (node: Node): boolean => {
      const children = node.children ?? [];

      for (const [index, child] of children.entries()) {
        // Whitespace between blocks is not visible text.
        if (child.type === "text" && child.value?.trim()) {
          const chars = Array.from(child.value);

          if (chars.length > left) {
            child.value = `${chars.slice(0, left).join("").trimEnd()}...`;
            node.children = children.slice(0, index + 1);

            return true;
          }

          left -= chars.length;
        }

        if (visit(child)) {
          node.children = children.slice(0, index + 1);

          return true;
        }
      }

      return false;
    };

    if (visit(tree)) {
      tree.children?.push({
        type: "element",
        tagName: "span",
        properties: { dataCut: true },
        children: [],
      });
    }
  };
}
