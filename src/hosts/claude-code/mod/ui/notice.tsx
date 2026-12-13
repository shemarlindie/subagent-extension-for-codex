import type { RenderChildren } from "claude-code";

import { Card } from "./card.tsx";
import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { Icon } from "./icon.tsx";
import { Marked } from "./marked.tsx";

type NoticeProps = {
  tone: "plain" | "info" | "warning" | "error";
  icon?: "folder";
  heading?: string;
  message?: string;
  metadata?: string;
  children?: RenderChildren;
};

/** The icon marks the first line. Forms and actions get the whole width. */
export function Notice({
  tone,
  icon,
  heading,
  message,
  metadata,
  children,
}: NoticeProps) {
  const warning = tone === "warning" || tone === "error";

  return (
    <Card tone={tone === "plain" ? undefined : tone}>
      <Marked
        lines
        mark={<Icon name={icon ?? (warning ? "alert" : "info")} size={14} />}
      >
        <Box flexDirection="column" flexShrink={1}>
          {heading && <Text weight="semibold">{heading}</Text>}
          {message && <Text>{message}</Text>}
          {metadata && <Help>{metadata}</Help>}
        </Box>
      </Marked>
      {children}
    </Card>
  );
}
