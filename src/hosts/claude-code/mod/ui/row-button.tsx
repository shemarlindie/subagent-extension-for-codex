import type { RenderChildren } from "claude-code";

import { actionPress } from "./action.tsx";
import { Box, Button } from "./elements.ts";
import { ICON_COLUMNS, MARK_COLUMNS, Marked } from "./marked.tsx";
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
  <Button key={id} label={label} plain onPress={actionPress(onPress)}>
    <Box paddingX="xs" paddingY="xs" columnGap="sm" alignItems="center">
      {children}
    </Box>
  </Button>
);

type RowWithDotProps = RowButtonProps & {
  dot: RenderChildren;
  /** Puts the dot at the row's end. */
  end?: boolean;
};

/**
 * Keep the dot outside the button so clients that draw only its label can
 * still show the dot. A positioned dot would cover an open menu.
 */
const RowWithDot = ({
  dot,
  end = false,
  children,
  ...row
}: RowWithDotProps) => (
  <Box flexDirection="column">
    <Box height={0} justifyContent={end ? "flex-end" : "flex-start"}>
      <Box flexShrink={0} paddingX="xs" paddingY="xs">
        {dot}
      </Box>
    </Box>
    <RowButton {...row}>{children}</RowButton>
  </Box>
);

type MarkedRowProps = RowButtonProps & {
  /** A dot or icon before the text, on its first line. */
  mark: RenderChildren;
};

/** A pressable row that starts with a mark. */
export const MarkedRowButton = ({ mark, children, ...row }: MarkedRowProps) =>
  isTerminal() ? (
    <RowButton {...row}>
      <Marked dot lines mark={mark}>
        {children}
      </Marked>
    </RowButton>
  ) : (
    <RowWithDot {...row} dot={<Marked dot lines mark={mark} />}>
      <Marked dot lines mark={null}>
        {children}
      </Marked>
    </RowWithDot>
  );

/** A dot's place at a row's end, which stays when there is no dot. */
const Signal = ({ children }: { children?: RenderChildren }) => (
  <Box
    width={ICON_COLUMNS}
    height={1}
    flexShrink={0}
    alignItems="center"
    justifyContent="center"
  >
    {children}
  </Box>
);

type SignalRowProps = RowButtonProps & {
  /** A dot at the end of the row's first line. */
  signal: RenderChildren;
};

/** A pressable row that ends with a dot. */
export function SignalRowButton({ signal, children, ...row }: SignalRowProps) {
  const content = (dot: RenderChildren) => (
    <Box columnGap={0.5} alignItems="flex-start" flexGrow={1} flexShrink={1}>
      {children}
      <Signal>{dot}</Signal>
    </Box>
  );

  return isTerminal() ? (
    <RowButton {...row}>{content(signal)}</RowButton>
  ) : (
    <RowWithDot {...row} end dot={<Signal>{signal}</Signal>}>
      {content(null)}
    </RowWithDot>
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
