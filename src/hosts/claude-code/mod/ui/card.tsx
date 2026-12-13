import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";
import { isTerminal } from "./view.ts";

type CardProps = {
  /** Colors the edge of a card that needs the user. */
  tone?: "warning" | "info" | "error";
  /** Fills the card without an edge, as messages from people are. */
  filled?: boolean;
  children?: RenderChildren;
};

const EDGES = { warning: "warning", info: "suggestion", error: "error" };
const FILL = "userMessageBackground";

/** Content set apart from the page. */
export function Card({ tone, filled = false, children }: CardProps) {
  // A fill has square corners without an edge, which costs the terminal two rows.
  const terminal = isTerminal();
  const edge = !filled || !terminal;

  return (
    <Box
      flexDirection="column"
      gap="xs"
      backgroundColor={FILL}
      paddingX={terminal && edge ? "sm" : "md"}
      {...(edge
        ? {
            borderStyle: "round",
            paddingY: "sm",
            ...(filled ? { borderColor: FILL } : {}),
            ...(tone ? { borderColor: EDGES[tone], borderDimColor: true } : {}),
          }
        : {})}
    >
      {children}
    </Box>
  );
}
