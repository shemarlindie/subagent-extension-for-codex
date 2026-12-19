import type { RenderChildren } from "claude-code";

import { Card } from "./card.tsx";
import { Box, Text } from "./elements.ts";
import { Icon } from "./icon.tsx";
import { Marked } from "./marked.tsx";

type NoticeProps = {
  tone: "info" | "warning" | "error";
  heading?: string;
  message?: string;
  children?: RenderChildren;
};

/** The icon marks the first line. Forms and actions get the whole width. */
export function Notice({ tone, heading, message, children }: NoticeProps) {
  const warning = tone === "warning" || tone === "error";

  return (
    <Card tone={tone}>
      <Marked lines mark={<Icon name={warning ? "alert" : "info"} />}>
        <Box flexDirection="column" flexShrink={1}>
          {heading && <Text weight="semibold">{heading}</Text>}
          {message && <Text>{message}</Text>}
        </Box>
      </Marked>
      {children}
    </Card>
  );
}
