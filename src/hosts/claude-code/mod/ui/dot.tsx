import { Box, Svg, Text } from "./elements.ts";
import { motion } from "./motion.ts";
import { isTerminal } from "./view.ts";

const GRAY = "rgba(128, 128, 128, 0.52)";

/** Match the Codex panel on graphical surfaces. */
const COLORS = {
  working: GRAY,
  queued: GRAY,
  attention: "#e0a800",
  unread: "suggestion",
};

/** The terminal's theme has names for the colors it can draw. */
const TERMINAL_COLORS = {
  working: "inactive",
  queued: "inactive",
  attention: "warning",
  unread: "suggestion",
};

type DotProps = {
  tone: keyof typeof COLORS;
  /** Holds still inside a button. */
  still?: boolean;
  /** A glyph in the text, so a button holding it keeps its own padding. */
  inline?: boolean;
};

/** One cell in the terminal, an 8 px core on graphical surfaces. */
export function Dot({ tone, still, inline }: DotProps) {
  if (isTerminal() || inline) {
    return (
      <Text
        size="footnote"
        color={isTerminal() ? TERMINAL_COLORS[tone] : COLORS[tone]}
      >
        ⏺
      </Text>
    );
  }

  const color = COLORS[tone];

  if (still || tone !== "working") {
    return (
      <Box
        padding={0}
        width={1}
        height={0.4}
        flexShrink={0}
        borderStyle="round"
        borderColor={color}
        backgroundColor={color}
      />
    );
  }

  const animation = motion("50% { opacity: .3 }", 1600, "ease-in-out");

  return (
    <Svg
      alt=""
      width={8}
      height={8}
      source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 8 8" fill="${color}">${animation}<circle class="moving" r="4"/></svg>`}
    />
  );
}
