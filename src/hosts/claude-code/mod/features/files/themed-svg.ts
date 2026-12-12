import {
  VISUAL_SERIES_COUNT,
  type VisualToken,
} from "../../../../../core/shared/tasks/visual.ts";
import { TOKEN_ALIASES } from "../../../../../panel/features/tasks/chat/visual/visual-aliases.ts";

/** The text color, faded. */
const faded = (percent: number) =>
  `color-mix(in srgb, currentColor ${percent}%, transparent)`;

/**
 * The variables a visual can use. The surface gives a drawing only its text
 * color, so the neutral ones come from that, and the rest suit either theme.
 */
const TOKENS: Record<VisualToken, string> = {
  "--text": "currentColor",
  "--muted": faded(62),
  // White behind dark text and black behind light text.
  "--background": "oklch(from currentColor round(1 - l, 1) 0 0)",
  "--surface": faded(5),
  "--border": faded(15),
  "--accent": "#3987e5",
  "--success": "#30a46c",
  "--warning": "#c98500",
  "--danger": "#e34948",
  "--fill": faded(8),
  "--radius": "8px",
  "--font-mono": "ui-monospace, monospace",
};

/** Categorical colors that read on a light or a dark page. */
const SERIES = [
  "#3987e5",
  "#eb6834",
  "#1baf7a",
  "#d99000",
  "#e0699a",
  "#0c9a0c",
  "#7d6fe0",
  "#e34948",
] as const satisfies readonly string[] & {
  length: typeof VISUAL_SERIES_COUNT;
};

const variables = [
  ...Object.entries(TOKENS),
  ...SERIES.map((color, index) => [`--series-${index + 1}`, color]),
].map(([name, value]) => `${name}:${value}`);

const STYLE = `<style>:root{${variables.join(";")};${TOKEN_ALIASES}}</style>`;

/** The root's opening tag, past any ">" inside its attributes. */
const ROOT = /<svg\b((?:"[^"]*"|'[^']*'|[^"'>])*)>/;

/**
 * An SVG as its own document, with the namespace and the variables that a
 * panel page would have given it.
 */
export const themedSvg = (source: string) =>
  source.replace(ROOT, (_root, attributes: string) => {
    const namespace = attributes.includes("xmlns=")
      ? ""
      : ' xmlns="http://www.w3.org/2000/svg"';

    return `<svg${namespace}${attributes}>${STYLE}`;
  });
