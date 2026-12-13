import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Icon } from "./icon.tsx";
import { isTerminal } from "./view.ts";

/** Muted supporting text, such as an explanation under a control. */
export const Help = ({ children }: { children?: RenderChildren }) => (
  <Text dimColor size="footnote">
    {children}
  </Text>
);

/** Text that stands in for content while it loads. */
export const Loading = ({ label = "Loading…" }: { label?: string }) => (
  <Box columnGap={1} alignItems="center">
    {!isTerminal() && <Icon name="progress" size={14} dim spin={700} />}
    <Text dimColor>{label}</Text>
  </Box>
);

/** What a page or section says when it has nothing to show. */
export const Empty = ({ children }: { children?: RenderChildren }) => (
  <Box justifyContent="center" paddingY="xl">
    <Text dimColor>{children}</Text>
  </Box>
);

/** What the user should know before going on. */
export const Warning = ({ children }: { children?: RenderChildren }) => (
  <Text color="warning" size="footnote">
    {children}
  </Text>
);

/** Why the last action failed. */
export const Failure = ({ children }: { children?: RenderChildren }) => (
  <Text color="error" size="footnote">
    {children}
  </Text>
);
