import { titleCase } from "../../../core/shared/text.ts";

const compactLevels: Record<string, string> = {
  none: "None",
  minimal: "Min",
  low: "L",
  medium: "M",
  high: "H",
  xhigh: "H+",
  max: "Max",
};

/** An effort as a summary abbreviation, such as "H"; unknown while the default is unresolved. */
export function compactReasoningLabel(value: string, inherited?: string) {
  const level = value === "default" ? inherited : value;

  return level && (compactLevels[level] ?? titleCase(level));
}

/**
 * The chip's text for an effort; the default reads as the inherited level.
 */
export function reasoningChipLabel(value: string, inherited?: string) {
  const level = value === "default" ? inherited : value;

  return level ? titleCase(level) : "Default";
}
