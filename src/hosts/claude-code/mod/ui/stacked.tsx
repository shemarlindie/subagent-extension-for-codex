import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

type StackedProps = {
  label: string;
  help?: RenderChildren;
  children?: RenderChildren;
};

/** A name and help above a control that takes the page's width. */
export const Stacked = ({ label, help, children }: StackedProps) => (
  <Box flexDirection="column" gap="xs">
    <Box flexDirection="column">
      <Text>{label}</Text>
      {help && <Help>{help}</Help>}
    </Box>
    {children}
  </Box>
);
