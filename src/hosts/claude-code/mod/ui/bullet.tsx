import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";

/** One item of a list, with its lines in line with each other. */
export const Bullet = ({ children }: { children?: RenderChildren }) => (
  <Box columnGap={1} alignItems="flex-start">
    <Text dimColor>•</Text>
    <Box flexDirection="column" flexShrink={1}>
      {children}
    </Box>
  </Box>
);
