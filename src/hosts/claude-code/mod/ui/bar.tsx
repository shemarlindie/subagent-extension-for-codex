import { Svg } from "./elements.ts";
import { motion } from "./motion.ts";

/** The surface gives a drawing only its text color, so tones fade that. */
const faded = (percent: number) =>
  `color-mix(in srgb, currentColor ${percent}%, transparent)`;

/**
 * Claude Code's progress blue, #1757ac on a light page and #6aabf1 on a dark
 * one, chosen by the text color's lightness.
 */
const ACCENT =
  "oklch(from currentColor calc(0.468 + 0.259 * round(l, 1)) calc(0.15 - 0.028 * round(l, 1)) calc(257.5 - 6 * round(l, 1)))";

const TONES = {
  done: ACCENT,
  current: `color-mix(in srgb, ${ACCENT} 45%, transparent)`,
  later: faded(14),
  warning: "#c98500",
};

export type BarPart = {
  /** Its share of the bar, relative to the other parts. */
  size: number;
  tone: keyof typeof TONES;
  /** Pulses like the working dot. */
  pulse?: boolean;
};

const HEIGHT = 4;
const ROUND = `height="${HEIGHT}" rx="${HEIGHT / 2}"`;
/** The space between parts, as a share of the bar's width. */
const GAP = 0.6;

type BarProps = {
  parts: BarPart[];
  /** Separates the parts, as the step bar's segments are. */
  gaps?: boolean;
  /** What the bar says, read out in place of the drawing. */
  alt: string;
};

/**
 * A 4 px bar across the slot, with rounded ends. The markup is as wide as the
 * slot and places parts in percent, so corners keep their radius at any
 * width. Separated parts each round their ends. Joined parts share one
 * rounded track, so they meet squarely. Surfaces without `Svg` draw nothing.
 */
export function Bar({ parts, gaps = false, alt }: BarProps) {
  const gap = gaps ? GAP : 0;
  const total = parts.reduce((sum, part) => sum + part.size, 0);
  const room = 100 - gap * (parts.length - 1);
  let x = 0;

  const rects = parts.map(({ size, tone, pulse }) => {
    const width = total ? (room * size) / total : 0;
    const rect = `<rect${pulse ? ' class="moving"' : ""} x="${x}%" width="${width}%" ${gaps ? ROUND : `height="${HEIGHT}"`} fill="${TONES[tone]}"/>`;
    x += width + gap;

    return rect;
  });

  const track = gaps
    ? rects.join("")
    : `<clipPath id="track"><rect width="100%" ${ROUND}/></clipPath><g clip-path="url(#track)">${rects.join("")}</g>`;

  const pulse = parts.some((part) => part.pulse)
    ? motion("50% { opacity: .3 }", 1600, "ease-in-out")
    : "";

  return (
    <Svg
      alt={alt}
      height={HEIGHT}
      source={`<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${HEIGHT}">${pulse}${track}</svg>`}
    />
  );
}
