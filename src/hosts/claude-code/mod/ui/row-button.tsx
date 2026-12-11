import type { RenderChildren } from "claude-code";

import { Box, Button } from "./elements.ts";
import { MARK_COLUMNS, Marked } from "./marked.tsx";
import { isTerminal } from "./view.ts";

/** Where a button's content starts in the terminal, which pads it further. */
const TERMINAL_INSET = 2;

/** The room before a row's content, for a row that isn't a button. */
export const rowInset = () => (isTerminal() ? TERMINAL_INSET : "xs");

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

type MarkedRowProps = RowButtonProps & {
  /** A dot or icon before the text, on its first line. */
  mark: RenderChildren;
};

/**
 * A pressable row that starts with a mark. A button can't hold a moving image,
 * so the mark sits behind the button, in a box that takes no width. A
 * positioned box would cover an open menu.
 */
export function MarkedRowButton({ mark, children, ...row }: MarkedRowProps) {
  const inside = isTerminal();

  return (
    <Box>
      {!inside && (
        <Box width={0} flexShrink={0}>
          <Box flexShrink={0} paddingX="xs" paddingY="xs">
            <Marked lines mark={mark} />
          </Box>
        </Box>
      )}
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <RowButton {...row}>
          <Marked lines mark={inside && mark}>
            {children}
          </Marked>
        </RowButton>
      </Box>
    </Box>
  );
}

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
