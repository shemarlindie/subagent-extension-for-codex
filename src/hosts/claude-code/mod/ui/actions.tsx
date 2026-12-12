import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";

/** The buttons that end a form or card, with the main one last. */
export const Actions = ({ children }: { children?: RenderChildren }) => (
  <Box
    columnGap="xs"
    rowGap="xs"
    flexWrap="wrap"
    alignItems="center"
    justifyContent="flex-end"
    paddingTop="xs"
  >
    {children}
  </Box>
);
