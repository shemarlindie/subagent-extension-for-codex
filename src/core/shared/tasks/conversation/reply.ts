/** The longest text excerpt in task events, task lists and host payloads. */
export const EVENT_EXCERPT_CHARS = 1500;

/** Keep the start of the text and mark where it was cut. */
export function replyExcerpt(text: string, max = EVENT_EXCERPT_CHARS) {
  if (text.length <= max) return text;

  const start = text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");

  return `${start}… (truncated)`;
}
