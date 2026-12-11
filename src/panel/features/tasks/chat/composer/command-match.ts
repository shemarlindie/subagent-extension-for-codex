import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";

/** The command a draft starts with, up to the first space, such as `/comp`. */
export const commandToken = (draft: string) =>
  /^\/[^\s/]*(?=\s|$)/.exec(draft)?.[0];

/** The partial command the caret is in, such as `comp` in `/com|p the plan`. */
export function commandQuery(draft: string, caret: number) {
  const token = commandToken(draft);

  return token && caret > 0 && caret <= token.length
    ? token.slice(1)
    : undefined;
}

/** Commands whose name, then an alias, starts with what's typed. */
export function matchingCommands(commands: ProviderCommand[], query: string) {
  const typed = query.toLowerCase();
  const starts = (name: string) => name.toLowerCase().startsWith(typed);

  return [
    ...commands.filter(({ name }) => starts(name)),
    ...commands.filter(
      ({ name, aliases }) => !starts(name) && aliases.some(starts),
    ),
  ];
}

/** A row's whole text, as its tooltip for when the row cuts it off. */
export const fullText = ({
  name,
  argument_hint,
  description,
}: ProviderCommand) =>
  [`/${name} ${argument_hint}`.trim(), description].filter(Boolean).join("\n");
