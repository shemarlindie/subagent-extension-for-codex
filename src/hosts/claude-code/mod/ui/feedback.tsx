import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";

/** Muted supporting text, such as an empty state. */
export const Help = ({ children }: { children?: RenderChildren }) => (
  <Text dimColor>{children}</Text>
);

/** Text that stands in for content while it loads. */
export const Loading = ({ label = "Loading…" }: { label?: string }) => (
  <Text dimColor italic>
    {label}
  </Text>
);

type NoticeProps = {
  tone?: "error" | "warning" | "info";
  children?: RenderChildren;
};

const COLORS = { error: "error", warning: "warning", info: "suggestion" };

/** A message set apart by a colored edge. */
export const Notice = ({ tone = "info", children }: NoticeProps) => (
  <Box
    flexDirection="column"
    borderStyle="round"
    borderColor={COLORS[tone]}
    paddingX={1}
  >
    {children}
  </Box>
);
