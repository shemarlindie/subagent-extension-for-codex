import { Box, Svg, Text } from "./elements.ts";
import { motion } from "./motion.ts";
import { isTerminal } from "./view.ts";

/** An icon's shapes on a grid 16 high, and the terminal's text for it. */
type IconShape = { text: string; shapes: string; width?: number };

const ICONS = {
  back: { text: "‹", shapes: '<path d="M10 3.5 5.5 8l4.5 4.5"/>' },
  open: { text: "▾", shapes: '<path d="m4 6.2 4 4 4-4"/>' },
  closed: { text: "▸", shapes: '<path d="m6.2 4 4 4-4 4"/>' },
  more: {
    text: "⋯",
    shapes: '<path stroke-width="2" d="M3.5 8h.01M8 8h.01M12.5 8h.01"/>',
  },
  done: { text: "✓", shapes: '<path d="m3.5 8.5 3 3 6-6.8"/>' },
  current: {
    text: "▸",
    shapes:
      '<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none"/>',
  },
  progress: {
    text: "▸",
    shapes:
      '<circle cx="8" cy="8" r="5" opacity=".3"/><path d="M8 3a5 5 0 0 1 5 5"/>',
  },
  pending: { text: "○", shapes: '<circle cx="8" cy="8" r="5"/>' },
  close: { text: "×", shapes: '<path d="m4.5 4.5 7 7m0-7-7 7"/>' },
  search: {
    text: "⌕",
    shapes: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3 3"/>',
  },
  researcher: {
    text: "∞",
    shapes:
      '<circle cx="4.5" cy="9" r="2.5"/><circle cx="11.5" cy="9" r="2.5"/><path d="M7 8.6c.6-.5 1.4-.5 2 0M2 8.5l1.3-4M14 8.5l-1.3-4"/>',
  },
  reviewer: {
    text: "±",
    shapes: '<path d="M8 2.5v6M5 5.5h6M5 12.5h6"/>',
  },
  implementer: {
    text: "<>",
    shapes: '<path d="M5.5 4.5 2 8l3.5 3.5m5-7L14 8l-3.5 3.5"/>',
  },
  worker: {
    text: "◇",
    shapes: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z"/>',
  },
  attach: {
    text: "+",
    shapes:
      '<path d="m13 7.3-5.4 5.4a3.2 3.2 0 0 1-4.6-4.6l5.6-5.5a2.1 2.1 0 0 1 3 3L6.2 11a1 1 0 0 1-1.5-1.5l5.1-5"/>',
  },
  copy: {
    text: "⧉",
    shapes:
      '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.8"/><path d="M10.5 5.5V4.6A1.6 1.6 0 0 0 8.9 3H4.6A1.6 1.6 0 0 0 3 4.6v4.3a1.6 1.6 0 0 0 1.6 1.6h.9"/>',
  },
  refresh: {
    text: "↻",
    shapes: '<path d="M13 8a5 5 0 1 1-1.5-3.6L13 6m0-3.5V6H9.5"/>',
  },
  "checkbox-off": {
    text: "☐",
    shapes: '<rect x="2" y="2" width="12" height="12" rx="3" opacity=".5"/>',
  },
  "checkbox-on": {
    text: "☑",
    shapes:
      '<mask id="m"><rect width="16" height="16" fill="#fff" stroke="none"/><path stroke="#000" stroke-width="1.7" d="m5 8.2 2.2 2.2L11 6"/></mask><rect x="1.3" y="1.3" width="13.4" height="13.4" rx="3.6" fill="currentColor" stroke="none" mask="url(#m)"/>',
  },
  "switch-off": {
    text: "[ ]",
    width: 28,
    shapes:
      '<rect x="1.6" y="1.6" width="24.8" height="12.8" rx="6.4" stroke-width="1.2" opacity=".6"/><circle cx="8" cy="8" r="4" fill="currentColor" stroke="none" opacity=".6"/>',
  },
  "switch-on": {
    text: "[x]",
    width: 28,
    shapes:
      '<mask id="s"><rect width="28" height="16" fill="#fff" stroke="none"/><circle cx="20" cy="8" r="4.6" fill="#000" stroke="none"/></mask><rect x="1" y="1" width="26" height="14" rx="7" fill="currentColor" stroke="none" mask="url(#s)"/>',
  },
  file: {
    text: "⤢",
    shapes: '<path d="M9.5 3H13v3.5M13 3 9 7M6.5 13H3V9.5M3 13l4-4"/>',
  },
  "radio-off": {
    text: "○",
    shapes: '<circle cx="8" cy="8" r="6" opacity=".5"/>',
  },
  "radio-on": {
    text: "●",
    shapes: '<circle cx="8" cy="8" r="4.5" stroke-width="4.4"/>',
  },
} satisfies Record<string, IconShape>;

export type IconName = keyof typeof ICONS;

type IconProps = {
  name: IconName;
  dim?: boolean;
  /** Turns the icon, taking this many milliseconds each time around. */
  spin?: number;
};

/** A small picture in the text's color. Its button or text says what it means. */
export function Icon({ name, dim = false, spin }: IconProps) {
  const { text, shapes, width = 16 }: IconShape = ICONS[name];
  if (isTerminal()) return <Text dimColor={dim}>{text}</Text>;

  const drawn = spin
    ? `${motion("to { transform: rotate(1turn) }", spin, "linear")}<g class="moving">${shapes}</g>`
    : shapes;

  return (
    <Box flexShrink={0}>
      <Svg
        source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"${dim ? ' opacity=".6"' : ""}>${drawn}</svg>`}
        alt=""
        width={width}
        height={16}
        isInteractive={Boolean(spin)}
      />
    </Box>
  );
}
