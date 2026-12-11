import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { isRoomy } from "./view.ts";

type LabeledProps = {
  label: string;
  /** What the control changes, below the label. */
  help?: RenderChildren;
  /** Keeps a small control beside the label in a narrow pane too. */
  inline?: boolean;
  children?: RenderChildren;
};

/** A control's name and help, with the control at the row's end. */
export function Labeled({
  label,
  help,
  inline = false,
  children,
}: LabeledProps) {
  const row = inline || isRoomy();

  return (
    <Box
      {...(row
        ? { justifyContent: "space-between", alignItems: "center" }
        : { flexDirection: "column" })}
      columnGap="md"
      rowGap={0.4}
    >
      <Box flexDirection="column" flexShrink={1}>
        <Text>{label}</Text>
        {help && <Help>{help}</Help>}
      </Box>
      <Box
        {...(row ? { flexShrink: 0 } : { flexWrap: "wrap" })}
        columnGap="xs"
        rowGap="xs"
        alignItems="center"
      >
        {children}
      </Box>
    </Box>
  );
}
