import type { RenderChildren } from "claude-code";

import { Box, Button } from "./elements.ts";
import { MARK_COLUMNS } from "./marked.tsx";
import { isTerminal } from "./view.ts";

/** Where a button's content starts in the terminal, which pads it further. */
const TERMINAL_INSET = 2;

type RowButtonProps = {
  id: string;
  /** Names the row for assistive tools. */
  label: string;
  onPress: () => unknown;
  children: RenderChildren;
};

/** A whole row to press, with room around its content for the hover fill. */
export const RowButton = ({ id, label, onPress, children }: RowButtonProps) => (
  <Button key={id} label={label} plain onPress={() => void onPress()}>
    <Box paddingX="xs" paddingY="xs" columnGap="sm" alignItems="center">
      {children}
    </Box>
  </Button>
);

/** What a pressable marked row shows below it, in line with its text. */
export const RowBody = ({ children }: { children?: RenderChildren }) => (
  <Box paddingLeft={isTerminal() ? TERMINAL_INSET : "xs"}>
    <Box
      flexDirection="column"
      flexGrow={1}
      flexShrink={1}
      gap="xs"
      paddingLeft={MARK_COLUMNS}
    >
      {children}
    </Box>
  </Box>
);
