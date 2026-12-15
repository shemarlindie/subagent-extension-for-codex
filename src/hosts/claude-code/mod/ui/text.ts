const SUBTITLE_CHARS = 160;

/** Bound long subtitles before they count against the drawing's text limit. */
export const oneLine = (text: string) =>
  text
    .slice(0, SUBTITLE_CHARS * 2)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUBTITLE_CHARS);

/** Text on one line within a width, ending in an ellipsis when cut. */
export function clip(text: string, width: number) {
  const line = text.replace(/\s+/g, " ").trim();

  return line.length > width
    ? `${line.slice(0, Math.max(0, width - 1)).trimEnd()}…`
    : line;
}
