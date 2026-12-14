/** Whether every word of a search appears in one of the texts, ignoring case. */
export function matchesWords(query: string, texts: (string | undefined)[]) {
  const text = texts.join(" ").toLowerCase();

  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
