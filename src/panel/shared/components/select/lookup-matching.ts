import type { SelectOption } from "./select-field.tsx";

/** Search includes collapsed choices and omits the controls that reveal them. */
export function visibleLookupOptions(
  options: SelectOption[],
  searching: boolean,
) {
  return options.filter((option) =>
    searching ? !option.disclosure : option.nested !== "collapsed",
  );
}

/**
 * Whether a field contains the query or a keyword starts with it. Keywords
 * match only from their start, so "ha" doesn't find "chatgpt".
 */
export function matchesSearch(
  query: string,
  fields: (string | undefined)[],
  keywords: string[] = [],
) {
  const text = query.trim().toLowerCase();

  return (
    fields.some((field) => field?.toLowerCase().includes(text)) ||
    keywords.some((keyword) => keyword.startsWith(text))
  );
}

export const matchesLookupOption = (option: SelectOption, query: string) =>
  matchesSearch(
    query,
    [option.searchValue ?? option.value, option.label, option.description],
    option.keywords,
  );
