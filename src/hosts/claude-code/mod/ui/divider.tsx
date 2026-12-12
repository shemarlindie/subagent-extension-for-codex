import { Box, Text } from "./elements.ts";
import { isTerminal, view } from "./view.ts";

/** A line across the page, in the color of a card's edge. */
const Line = ({ color }: { color: string }) => (
  <Box flexGrow={1} minWidth={2} height={0.05} backgroundColor={color} />
);

type DividerProps = { label: string; color?: string };

/** The columns the two lines and the room around the label need. */
const LINE_COLUMNS = 14;

/** A label between two lines that splits a conversation. One that wraps goes without them. */
export function Divider({ label, color }: DividerProps) {
  const { bodyColumns } = view().event.props;

  const text = (
    <Text size="footnote" {...(color ? { color } : { dimColor: true })}>
      {label}
    </Text>
  );

  if (label.length > bodyColumns - LINE_COLUMNS) return text;

  // The terminal has no part of a row to draw a line with.
  if (isTerminal()) {
    return (
      <Box columnGap={1}>
        <Text dimColor>──</Text>
        {text}
      </Box>
    );
  }

  return (
    <Box columnGap="sm" alignItems="center">
      <Line color={color ?? "promptBorderShimmer"} />
      <Box flexShrink={1}>{text}</Box>
      <Line color={color ?? "promptBorderShimmer"} />
    </Box>
  );
}
