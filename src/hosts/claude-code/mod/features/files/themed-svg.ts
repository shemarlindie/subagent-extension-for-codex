import {
  VISUAL_SERIES_COUNT,
  type VisualToken,
} from "../../../../../core/shared/tasks/visual.ts";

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

/** Claude Code's names for the same colors, which workers also use. */
const ALIASES: Record<string, string> = {
  "--text-primary": "var(--text)",
  "--text-secondary": "var(--muted)",
  "--text-muted": "var(--muted)",
  "--surface-0": "var(--surface)",
  "--surface-1": "var(--background)",
  "--surface-2": "var(--background)",
  "--bg-neutral": "var(--fill)",
  "--border-strong": faded(25),
  ...Object.fromEntries(
    ["accent", "success", "warning", "danger"].flatMap((role) => [
      [`--text-${role}`, `var(--${role})`],
      [`--border-${role}`, `var(--${role})`],
      [`--bg-${role}`, `color-mix(in srgb, var(--${role}) 15%, transparent)`],
    ]),
  ),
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
  ...Object.entries({ ...TOKENS, ...ALIASES }),
  ...SERIES.map((color, index) => [`--series-${index + 1}`, color]),
].map(([name, value]) => `${name}:${value}`);

const STYLE = `<style>:root{${variables.join(";")}}</style>`;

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
