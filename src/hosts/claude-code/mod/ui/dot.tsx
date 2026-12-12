import { Svg, Text } from "./elements.ts";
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

/** Moving dots, as large as the ones drawn as text. */
const MOVING: Partial<Record<DotTone, () => string>> = {
  // Fades in and out.
  working: () =>
    `${motion("50% { opacity: .3 }", 1600, "ease-in-out")}<circle class="moving" cx="8" cy="8" r="5" fill="${GRAY}"/>`,
  // Glows around a steady dot.
  running: () =>
    `${motion("50% { opacity: .3 }", 2400, "ease-in-out")}<circle class="moving" cx="8" cy="8" r="8" fill="${GREEN}" opacity=".15"/><circle cx="8" cy="8" r="5" fill="${GREEN}"/>`,
};

type DotProps = {
  tone: DotTone;
  /** Holds still, for a dot inside a button. */
  still?: boolean;
};

/** A task's or an activity's state, as the Codex panel draws it. */
export function Dot({ tone, still = false }: DotProps) {
  const terminal = isTerminal();
  const moving = still ? undefined : MOVING[tone];

  if (moving && !terminal) {
    return (
      <Svg
        source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${moving()}</svg>`}
        alt=""
        width={16}
        height={16}
        isInteractive
      />
    );
  }

  return (
    <Text size="footnote" color={(terminal ? TERMINAL_COLORS : COLORS)[tone]}>
      {terminal ? "⏺" : "●"}
    </Text>
  );
}
