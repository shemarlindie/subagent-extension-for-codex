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

export function matchesLookupOption(option: SelectOption, query: string) {
  const text = query.trim().toLowerCase();

  return [
    option.searchValue ?? option.value,
    option.label,
    option.description,
  ].some((part) => part?.toLowerCase().includes(text));
}
