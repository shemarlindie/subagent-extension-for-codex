import type { RenderChildren } from "claude-code";

import { Card } from "./card.tsx";
import { Dot } from "./dot.tsx";
import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

type ActionCardProps = {
  /** Bold first line, with the attention dot when the action blocks the worker. */
  title?: string;
  /** A plain first line, where a tab already names the card. */
  lead?: string;
  /** A short fact at the top right, such as the tool or the amount used. */
  detail?: string;
  blocking?: boolean;
  /** A request too large to show. */
  warning?: boolean;
  children?: RenderChildren;
};

/** Something only the user can do, as a card in Needs you. */
export function ActionCard({
  title,
  lead,
  detail,
  blocking,
  warning,
  children,
}: ActionCardProps) {
  const first = title ?? lead;

  return (
    <Card {...(warning ? { tone: "warning" } : { appearance: "outline" })}>
      {(first || detail) && (
        // A lead can wrap, so the detail stays level with its first line.
        <Box alignItems={title ? "center" : "flex-start"} columnGap={1}>
          {title && blocking && <Dot tone="attention" />}
          <Box flexGrow={1} flexShrink={1}>
            {first && (
              <Text weight={title ? "semibold" : "regular"}>{first}</Text>
            )}
          </Box>
          {detail && (
            <Box flexShrink={0}>
              <Help>{detail}</Help>
            </Box>
          )}
        </Box>
      )}
      {children}
    </Card>
  );
}
