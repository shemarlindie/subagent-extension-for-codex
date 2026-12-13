import { Box, Svg, Text } from "./elements.ts";
import { motion } from "./motion.ts";
import { isTerminal } from "./view.ts";

type DotTone =
  | "working"
  | "queued"
  | "attention"
  | "unread"
  | "quiet"
  | "running"
  | "completed"
  | "failed"
  | "warning"
  | "info";

const GRAY = "rgba(128, 128, 128, 0.52)";
const GREEN = "rgb(0, 162, 64)";

/**
 * The Codex panel's dot colors. Its gray, green and bright yellow suit both
 * themes, and the rest are the theme's own.
 */
const COLORS: Record<DotTone, string> = {
  working: GRAY,
  queued: GRAY,
  attention: "#e0a800",
  unread: "suggestion",
  quiet: "inactive",
  running: GREEN,
  completed: GREEN,
  failed: "error",
  warning: "warning",
  info: "inactive",
};

/** The terminal's theme has names for the colors it can draw. */
const TERMINAL_COLORS: Record<DotTone, string> = {
  ...COLORS,
  working: "inactive",
  queued: "inactive",
  attention: "warning",
  running: "success",
  completed: "success",
};

type DotProps = {
  tone: DotTone;
  /** Holds still inside a button. */
  still?: boolean;
};

/** One cell in the terminal, an 8 px core on graphical surfaces. */
export function Dot({ tone, still }: DotProps) {
  if (isTerminal()) {
    return (
      <Text size="footnote" color={TERMINAL_COLORS[tone]}>
        ⏺
      </Text>
    );
  }

  const color = COLORS[tone];

  if (still || (tone !== "working" && tone !== "running")) {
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

  // An image stays transparent in dark mode. Interactive SVG frames can paint white.
  const glow = tone === "running";
  const size = glow ? 16 : 8;

  const animation = motion(
    "50% { opacity: .3 }",
    glow ? 2400 : 1600,
    "ease-in-out",
  );

  const circles = glow
    ? '<circle class="moving" r="8" opacity=".15"/><circle r="4"/>'
    : '<circle class="moving" r="4"/>';

  return (
    <Svg
      alt=""
      width={size}
      height={size}
      source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" fill="${color}">${animation}${circles}</svg>`}
    />
  );
}
