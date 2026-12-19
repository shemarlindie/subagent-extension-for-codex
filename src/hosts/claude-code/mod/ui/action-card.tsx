import type { RenderChildren } from "claude-code";

import { Card } from "./card.tsx";
import { Dot } from "./dot.tsx";
import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

type ActionCardProps = {
  /** Bold first line, with the attention dot when the action blocks the worker. */
  title: string;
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
  detail,
  blocking,
  warning,
  children,
}: ActionCardProps) {
  return (
    <Card {...(warning ? { tone: "warning" } : { appearance: "outline" })}>
      <Box alignItems="center" columnGap={1}>
        {blocking && <Dot tone="attention" />}
        <Box flexGrow={1} flexShrink={1}>
          <Text weight="semibold">{title}</Text>
        </Box>
        {detail && (
          <Box flexShrink={0}>
            <Help>{detail}</Help>
          </Box>
        )}
      </Box>
      {children}
    </Card>
  );
}
