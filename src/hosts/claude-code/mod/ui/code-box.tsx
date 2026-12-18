import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { isTerminal } from "./view.ts";

const FILL = "userMessageBackground";

type CodeBoxProps = {
  text: string;
  /** Controls at the end of the line, such as Copy. */
  children?: RenderChildren;
};

/**
 * Mono text on a tinted strip. Claude Code's `Code` pads more than a command
 * needs and inline Markdown code too little. A border in the fill's color
 * rounds the corners. The terminal draws the text alone.
 */
export function CodeBox({ text, children }: CodeBoxProps) {
  const strip = isTerminal()
    ? {}
    : ({
        borderStyle: "round",
        borderColor: FILL,
        backgroundColor: FILL,
        paddingX: "sm",
        paddingY: 0.35,
      } as const);

  return (
    <Box columnGap="xs" alignItems="center" {...strip}>
      <Box flexGrow={1} flexShrink={1}>
        <Text mono>{text}</Text>
      </Box>
      {children}
    </Box>
  );
}
