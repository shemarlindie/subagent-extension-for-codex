import alert from "../../../../../assets/icons/alert-triangle.svg";
import checkCircleFilled from "../../../../../assets/icons/check-circle-filled.svg";
import chevronDown from "../../../../../assets/icons/chevron-down.svg";
import childAgent from "../../../../../assets/icons/child-agent.svg";
import circleDashed from "../../../../../assets/icons/circle-dashed.svg";
import circleProgress from "../../../../../assets/icons/circle-progress.svg";
import close from "../../../../../assets/icons/close.svg";
import code from "../../../../../assets/icons/code.svg";
import copy from "../../../../../assets/icons/copy.svg";
import diffSearch from "../../../../../assets/icons/diff-search.svg";
import expandDiagonal from "../../../../../assets/icons/expand-diagonal.svg";
import eye from "../../../../../assets/icons/eye.svg";
import folder from "../../../../../assets/icons/folder-x.svg";
import glasses from "../../../../../assets/icons/glasses.svg";
import info from "../../../../../assets/icons/info.svg";
import moreCircle from "../../../../../assets/icons/more-circle.svg";
import moreHorizontal from "../../../../../assets/icons/more-horizontal.svg";
import paperPlane from "../../../../../assets/icons/paper-plane.svg";
import paperclip from "../../../../../assets/icons/paperclip.svg";
import pinOff from "../../../../../assets/icons/pin-off.svg";
import pin from "../../../../../assets/icons/pin.svg";
import quietConstellation from "../../../../../assets/icons/quiet-constellation.svg";
import refresh from "../../../../../assets/icons/refresh.svg";
import search from "../../../../../assets/icons/search.svg";
import { Box, Svg, Text } from "./elements.ts";
import { motion } from "./motion.ts";
import { isTerminal } from "./view.ts";

/** An icon's shapes on a grid 16 high, and the terminal's text for it. */
type IconShape = { text: string; shapes: string; width?: number };

/** A shared icon, drawn `size` wide in the middle of the grid. */
function shared(file: string, size: number, turn = 0) {
  const start = (16 - size) / 2;

  const placed = file.replace(
    /width="24"\s+height="24"/,
    `x="${start}" y="${start}" width="${size}" height="${size}"`,
  );

  return turn ? `<g transform="rotate(${turn} 8 8)">${placed}</g>` : placed;
}

const ICONS = {
  pin: { text: "✧", shapes: shared(pin, 14) },
  unpin: { text: "×", shapes: shared(pinOff, 14) },
  "expand-diagonal": { text: "↗", shapes: shared(expandDiagonal, 13.4) },
  alert: { text: "!", shapes: shared(alert, 14) },
  info: { text: "i", shapes: shared(info, 14) },
  folder: { text: "×", shapes: shared(folder, 14) },
  back: { text: "‹", shapes: shared(chevronDown, 12, 90) },
  open: { text: "▾", shapes: shared(chevronDown, 9) },
  closed: { text: "▸", shapes: shared(chevronDown, 9, -90) },
  up: { text: "▴", shapes: shared(chevronDown, 9, 180) },
  more: { text: "⋯", shapes: shared(moreHorizontal, 14) },
  done: { text: "✓", shapes: shared(checkCircleFilled, 14) },
  current: { text: "▸", shapes: shared(moreCircle, 14) },
  progress: { text: "▸", shapes: shared(circleProgress, 14) },
  pending: { text: "○", shapes: shared(circleDashed, 14) },
  close: { text: "×", shapes: shared(close, 9) },
  search: { text: "⌕", shapes: shared(search, 12) },
  glasses: { text: "∞", shapes: shared(glasses, 12) },
  "diff-search": { text: "±", shapes: shared(diffSearch, 12) },
  code: { text: "<>", shapes: shared(code, 12) },
  "quiet-constellation": { text: "◇", shapes: shared(quietConstellation, 12) },
  agent: { text: "•", shapes: shared(childAgent, 14) },
  attach: { text: "+", shapes: shared(paperclip, 12) },
  send: { text: "➤", shapes: shared(paperPlane, 12) },
  copy: { text: "⧉", shapes: shared(copy, 12) },
  copySmall: { text: "⧉", shapes: shared(copy, 10) },
  separator: {
    text: "|",
    width: 4,
    shapes:
      '<path d="M2 3v10" stroke-width="1" stroke-linecap="butt" opacity=".5"/>',
  },
  refresh: { text: "↻", shapes: shared(refresh, 12) },
  preview: { text: "⤢", shapes: shared(eye, 14) },
  // The app has no such controls for a mod, so these are drawn here.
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
