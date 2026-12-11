/** Text on one line within a width, ending in an ellipsis when cut. */
export function clip(text: string, width: number) {
  const line = text.replace(/\s+/g, " ").trim();

  return line.length > width
    ? `${line.slice(0, Math.max(0, width - 1)).trimEnd()}…`
    : line;
}
