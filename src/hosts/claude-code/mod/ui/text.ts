/** Text on one line within a width, ending in an ellipsis when cut. */
export function clip(text: string, width: number) {
  const line = text.replace(/\s+/g, " ").trim();

  return line.length > width
    ? `${line.slice(0, Math.max(0, width - 1)).trimEnd()}…`
    : line;
}

/** Text within a width, with its middle cut so both ends show. */
export function clipMiddle(text: string, width: number) {
  if (text.length <= width) return text;
  const kept = Math.max(0, width - 1);
  const start = Math.ceil(kept / 2);

  return `${text.slice(0, start)}…${text.slice(text.length - (kept - start))}`;
}
