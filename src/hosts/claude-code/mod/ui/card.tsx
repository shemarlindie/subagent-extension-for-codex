import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";
import { isTerminal } from "./view.ts";

type CardProps = {
  /** Colors the edge of a card that needs the user. */
  tone?: "warning" | "info" | "error";
  /** The default card has both an edge and a fill. */
  appearance?: "outline" | "filled";
  children?: RenderChildren;
};

const EDGES = { warning: "warning", info: "suggestion", error: "error" };
const FILL = "userMessageBackground";

/** Content set apart from the page. */
export function Card({ tone, appearance, children }: CardProps) {
  // A fill has square corners without an edge, which costs the terminal two rows.
  const filled = appearance === "filled";
  const edge = !filled || !isTerminal();

  return (
    <Box
      flexDirection="column"
      gap="xs"
      {...(appearance === "outline"
        ? { borderDimColor: true }
        : { backgroundColor: FILL })}
      paddingX={filled && edge ? 1.3 : "md"}
      {...(edge
        ? {
            borderStyle: "round",
            paddingY: filled ? 0.825 : "sm",
            ...(filled ? { borderColor: FILL } : {}),
            ...(tone ? { borderColor: EDGES[tone], borderDimColor: true } : {}),
          }
        : {})}
    >
      {children}
    </Box>
  );
}
