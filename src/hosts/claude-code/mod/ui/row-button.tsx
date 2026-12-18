import type { RenderChildren } from "claude-code";

import { actionPress, type PressProps } from "./action.tsx";
import { Box, Button } from "./elements.ts";
import { MARK_COLUMNS } from "./marked.tsx";
import { isTerminal } from "./view.ts";

/** Where a button's content starts in the terminal, which pads it further. */
const TERMINAL_INSET = 2;

/** The room before a row's content, for a row that isn't a button. */
export const rowInset = () => (isTerminal() ? TERMINAL_INSET : "xs");

type RowButtonProps = PressProps & {
  children: RenderChildren;
};

/**
 * A whole row to press, with room around its content for the hover fill. Task
 * list pages depend on its height. See `features/tasks/list-pages.ts`.
 */
export const RowButton = ({
  id,
  label,
  disabled,
  onPress,
  children,
}: RowButtonProps) => (
  <Button key={id} label={label} plain onPress={actionPress(onPress, disabled)}>
    <Box paddingX="xs" paddingY="sm" columnGap={1} alignItems="center">
      {children}
    </Box>
  </Button>
);

/** What a pressable marked row shows below it, in line with its text. */
export const RowBody = ({ children }: { children?: RenderChildren }) => (
  <Box paddingLeft={rowInset()}>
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
