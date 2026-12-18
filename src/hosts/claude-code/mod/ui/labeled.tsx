import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

type LabeledProps = {
  label: string;
  /** What the control changes, below the label. */
  help?: RenderChildren;
  children?: RenderChildren;
};

/** Keep the label and control together, with help spanning the row below. */
export const Labeled = ({ label, help, children }: LabeledProps) => (
  <Box flexDirection="column" gap={0.4}>
    <Box
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      columnGap="sm"
      rowGap={0.4}
    >
      <Text weight="medium">{label}</Text>
      <Box alignItems="center" flexWrap="wrap" gap="xs" flexShrink={1}>
        {children}
      </Box>
    </Box>
    {help && <Help>{help}</Help>}
  </Box>
);

/** A name and help above a control that takes the page's width. */
export const Stacked = ({ label, help, children }: LabeledProps) => (
  <Box flexDirection="column" gap="xs">
    <Box flexDirection="column">
      <Text weight="medium">{label}</Text>
      {help && <Help>{help}</Help>}
    </Box>
    {children}
  </Box>
);
