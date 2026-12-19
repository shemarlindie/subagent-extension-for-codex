import alert from "../../../../../assets/icons/alert-triangle.svg";
import archiveAll from "../../../../../assets/icons/archive-all.svg";
import archiveCompleted from "../../../../../assets/icons/archive-completed.svg";
import archive from "../../../../../assets/icons/archive.svg";
import checkCircleFilled from "../../../../../assets/icons/check-circle-filled.svg";
import check from "../../../../../assets/icons/check.svg";
import chevronDown from "../../../../../assets/icons/chevron-down.svg";
import childAgent from "../../../../../assets/icons/child-agent.svg";
import circleDashed from "../../../../../assets/icons/circle-dashed.svg";
import circleProgress from "../../../../../assets/icons/circle-progress.svg";
import close from "../../../../../assets/icons/close.svg";
import code from "../../../../../assets/icons/code.svg";
import copy from "../../../../../assets/icons/copy.svg";
import diffSearch from "../../../../../assets/icons/diff-search.svg";
import diff from "../../../../../assets/icons/diff.svg";
import expandDiagonal from "../../../../../assets/icons/expand-diagonal.svg";
import eyeOff from "../../../../../assets/icons/eye-off.svg";
import eye from "../../../../../assets/icons/eye.svg";
import folder from "../../../../../assets/icons/folder-x.svg";
import glasses from "../../../../../assets/icons/glasses.svg";
import image from "../../../../../assets/icons/image.svg";
import info from "../../../../../assets/icons/info.svg";
import message from "../../../../../assets/icons/message.svg";
import moreCircle from "../../../../../assets/icons/more-circle.svg";
import moreHorizontal from "../../../../../assets/icons/more-horizontal.svg";
import paperPlane from "../../../../../assets/icons/paper-plane.svg";
import paperclip from "../../../../../assets/icons/paperclip.svg";
import pencil from "../../../../../assets/icons/pencil.svg";
import pinOff from "../../../../../assets/icons/pin-off.svg";
import pin from "../../../../../assets/icons/pin.svg";
import quietConstellation from "../../../../../assets/icons/quiet-constellation.svg";
import refresh from "../../../../../assets/icons/refresh.svg";
import search from "../../../../../assets/icons/search.svg";
import sliders from "../../../../../assets/icons/sliders.svg";
import { Box, Svg, Text } from "./elements.ts";
import { motion } from "./motion.ts";
import { isTerminal } from "./view.ts";

/** An icon's shapes on a grid 16 high, and the terminal's text for it. */
type IconShape = { text: string; width?: number } & (
  { file: string; turn?: number } | { shapes: string }
);

/** A shared icon, drawn `size` wide in the middle of the grid. */
function shared(file: string, size: number, turn = 0) {
  const start = (16 - size) / 2;

  // Some shared files leave out their size, so the tag gets a new one.
  const placed = file.replace(
    /<svg\b[^>]*/,
    (tag) =>
      `${tag.replace(/\s(?:width|height)="24"/g, "")} x="${start}" y="${start}" width="${size}" height="${size}"`,
  );

  return turn ? `<g transform="rotate(${turn} 8 8)">${placed}</g>` : placed;
}

const ICONS = {
  archive: { text: "□", file: archive },
  "archive-completed": { text: "✓", file: archiveCompleted },
  "archive-all": { text: "□", file: archiveAll },
  rename: { text: "✎", file: pencil },
  unread: { text: "○", file: eyeOff },
  pin: { text: "✧", file: pin },
  unpin: { text: "×", file: pinOff },
  "expand-diagonal": { text: "↗", file: expandDiagonal },
  alert: { text: "!", file: alert },
  info: { text: "i", file: info },
  folder: { text: "×", file: folder },
  back: { text: "‹", file: chevronDown, turn: 90 },
  open: { text: "▾", file: chevronDown },
  closed: { text: "▸", file: chevronDown, turn: -90 },
  up: { text: "▴", file: chevronDown, turn: 180 },
  more: { text: "⋯", file: moreHorizontal },
  done: { text: "✓", file: checkCircleFilled },
  current: { text: "▸", file: moreCircle },
  progress: { text: "▸", file: circleProgress },
  working: { text: "▸", file: circleProgress },
  pending: { text: "○", file: circleDashed },
  close: { text: "×", file: close },
  search: { text: "⌕", file: search },
  glasses: { text: "∞", file: glasses },
  "diff-search": { text: "±", file: diffSearch },
  code: { text: "<>", file: code },
  "quiet-constellation": { text: "◇", file: quietConstellation },
  agent: { text: "•", file: childAgent },
  attach: { text: "+", file: paperclip },
  send: { text: "➤", file: paperPlane },
  copy: { text: "⧉", file: copy },
  check: { text: "✓", file: check },
  refresh: { text: "↻", file: refresh },
  preview: { text: "⤢", file: eye },
  image: { text: "▣", file: image },
  sliders: { text: "≡", file: sliders },
  message: { text: "▭", file: message },
  diff: { text: "±", file: diff },
  // The app has no such controls for a mod, so these are drawn here.
  "checkbox-off": {
    text: "☐",
    shapes: '<rect x="2" y="2" width="12" height="12" rx="3"/>',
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
      '<rect x="1.6" y="1.6" width="24.8" height="12.8" rx="6.4" stroke-width="1.2"/><circle cx="8" cy="8" r="4" fill="currentColor" stroke="none"/>',
  },
  "switch-on": {
    text: "[x]",
    width: 28,
    shapes:
      '<mask id="s"><rect width="28" height="16" fill="#fff" stroke="none"/><circle cx="20" cy="8" r="4.6" fill="#000" stroke="none"/></mask><rect x="1" y="1" width="26" height="14" rx="7" fill="currentColor" stroke="none" mask="url(#s)"/>',
  },
  "radio-off": {
    text: "○",
    shapes: '<circle cx="8" cy="8" r="6" opacity=".7"/>',
  },
  "radio-on": {
    text: "●",
    shapes: '<circle cx="8" cy="8" r="4.5" stroke-width="4.4"/>',
  },
} satisfies Record<string, IconShape>;

export type IconName = keyof typeof ICONS;

type IconProps = {
  name: IconName;
  /** Size of a shared SVG inside the fixed 16 px slot. */
  size?: number;
  dim?: boolean;
  /** Draws it in the attention dot's amber. */
  warning?: boolean;
};

/** The attention dot's amber, as the Codex panel draws it. */
const WARNING = "#e0a800";

/** Amber text, by the terminal theme's name where it has one. */
export const warningColor = () => (isTerminal() ? "warning" : WARNING);

/** A small picture in the text's color. Its button or text says what it means. */
export function Icon({
  name,
  size = name === "close" ? 9 : 14,
  dim = false,
  warning = false,
}: IconProps) {
  const icon: IconShape = ICONS[name];
  const { text, width = 16 } = icon;

  if (isTerminal()) {
    return warning ? (
      <Text color={warningColor()}>{text}</Text>
    ) : (
      <Text dimColor={dim}>{text}</Text>
    );
  }

  const shapes =
    "file" in icon ? shared(icon.file, size, icon.turn) : icon.shapes;

  const drawn =
    name === "working"
      ? `${motion("to { transform: rotate(1turn) }", 2400, "linear")}<g class="moving">${shapes}</g>`
      : shapes;

  return (
    // Desktop moves the image between drawings. Keep its 16 px slot while it moves.
    <Box flexShrink={0} minHeight={0.8}>
      <Svg
        source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 16" fill="none" stroke="currentColor"${warning ? ` color="${WARNING}"` : ""} stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"${dim ? ' opacity=".6"' : ""}>${drawn}</svg>`}
        alt=""
        width={width}
        height={16}
      />
    </Box>
  );
}
