import type {
  HelpPart,
  ModelScope,
  SettingRow,
  SettingSection,
} from "../settings-layout.ts";

const helpText = (help: HelpPart[] = []) =>
  help.map((part) => (typeof part === "string" ? part : part.text)).join("");

const normalize = (text: string) => text.toLowerCase().trim();

const searchable = (text: string) =>
  `${normalize(text)} ${normalize(text).replace(/[._-]+/g, " ")}`;

type SearchableField = {
  path: string;
  label: string;
  secondaryLabel?: string;
  help?: HelpPart[];
  keywords?: string[];
  options?: { value: string; label: string; description?: string }[];
};

export interface SettingsSearchMatch {
  /** Smaller scores put direct matches ahead of incidental matches. */
  score: number;
  explanation?: string;
  expandInstructions?: boolean;
}

/** Search stable metadata, so editing values cannot change the result set. */
export function settingsSearch(query: string) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);

  const matches = (text: string) => {
    const source = searchable(text);

    return terms.every((term) => source.includes(term));
  };

  const fieldMatch = (
    section: SettingSection,
    fields: SearchableField[],
    label: string,
  ): SettingsSearchMatch | undefined => {
    if (!terms.length) return { score: 0 };
    const labels = [label, ...fields.map((field) => field.label)].join(" ");
    const paths = fields.map((field) => field.path).join(" ");

    const help = fields
      .flatMap((field) => [helpText(field.help), field.secondaryLabel])
      .join(" ");

    const options = fields.flatMap((field) => field.options ?? []);
    const keywords = fields.flatMap((field) => field.keywords ?? []);
    const context = `${section.title} ${helpText(section.help)}`;

    if (
      !matches(
        [
          labels,
          paths,
          help,
          context,
          ...keywords,
          ...options.flatMap((option) => [
            option.label,
            option.value,
            option.description ?? "",
          ]),
        ].join(" "),
      )
    ) {
      return;
    }

    if (matches(labels)) return { score: 0 };

    if (matches(paths)) {
      return {
        score: 0,
        explanation: `Setting: ${fields.find((field) => matches(field.path))?.path ?? paths}`,
      };
    }

    if (matches(`${labels} ${paths} ${help}`)) return { score: 1 };

    const option = options.find((option) =>
      matches(
        `${labels} ${option.label} ${option.value} ${option.description ?? ""}`,
      ),
    );

    if (option) {
      const detail =
        option.description &&
        !matches(`${labels} ${option.label} ${option.value}`)
          ? `: ${option.description}`
          : "";

      return { score: 2, explanation: `Includes ${option.label}${detail}` };
    }

    const alias = keywords.find((keyword) =>
      terms.some((term) => searchable(keyword).includes(term)),
    );

    if (alias) return { score: 2, explanation: `Related to ${alias}` };
    if (matches(context)) return { score: 3 };

    return { score: 2, explanation: `In ${section.title}` };
  };

  const scopeMatch = (section: SettingSection, scope: ModelScope) => {
    const result = fieldMatch(
      section,
      [
        scope.model,
        scope.effort,
        ...(scope.instructions ? [scope.instructions] : []),
      ],
      scope.label,
    );

    if (!result) return;

    return {
      ...result,
      expandInstructions: Boolean(
        terms.length &&
        scope.instructions &&
        terms.some(
          (term) =>
            searchable(
              `${scope.instructions?.path} ${scope.instructions?.label} ${helpText(scope.instructions?.help)}`,
            ).includes(term) &&
            !searchable(
              `${scope.label} ${scope.model.path} ${scope.model.label} ${scope.effort.path} ${scope.effort.label}`,
            ).includes(term),
        ),
      ),
    };
  };

  const rowMatch = (
    section: SettingSection,
    row: Exclude<SettingRow, { kind: "models" }>,
  ) =>
    fieldMatch(
      section,
      row.kind === "budget"
        ? [
            row,
            { path: `${row.path}.enabled`, label: row.label },
            { path: `${row.path}.amount`, label: row.label },
          ]
        : [row],
      row.label,
    );

  // Count the policy section once and match all terms within the same provider.
  const policyMatch = (section: SettingSection) =>
    section.policyGroups
      ?.flatMap(({ title, description, facts }) => {
        const match = fieldMatch(
          section,
          [
            { path: "", label: title, help: [description] },
            ...facts.map(({ label, detail }) => ({
              path: "",
              label,
              help: [detail],
            })),
          ],
          section.title,
        );

        return match ? [match] : [];
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, 1) ?? [];

  /** Rank once for the visible rows and policy, and the section's result count. */
  const sectionResult = (section: SettingSection) => {
    const matches = policyMatch(section);
    const policy = matches.length > 0;

    const keep = (match: SettingsSearchMatch | undefined) => {
      if (match) matches.push(match);

      return match;
    };

    const rows = section.rows.map((row) => {
      const scopes =
        row.kind === "models"
          ? row.scopes.map((scope) => ({
              scope,
              match: keep(scopeMatch(section, scope)),
            }))
          : [];

      if (terms.length) {
        scopes.sort(
          (a, b) => (a.match?.score ?? Infinity) - (b.match?.score ?? Infinity),
        );
      }

      const match =
        row.kind === "models" ? undefined : keep(rowMatch(section, row));

      const score =
        row.kind === "models"
          ? Math.min(...scopes.map(({ match }) => match?.score ?? Infinity))
          : (match?.score ?? Infinity);

      return { row, scopes, match, score };
    });

    if (terms.length) rows.sort((a, b) => a.score - b.score);

    return { rows, matches, policy };
  };

  return {
    active: terms.length > 0,
    terms,
    matches,
    rowMatch,
    scopeMatch,
    sectionResult,
  };
}

export type SettingsSearch = ReturnType<typeof settingsSearch>;

export const NO_RESULTS_HINT =
  "Try fewer words or a setting name, such as “model” or “runtime”.";

/** How many settings a search found, and in how many sections. */
export const searchSummary = (
  query: string,
  results: number,
  sections: number,
) =>
  results
    ? `${results} ${results === 1 ? "result" : "results"} across ${sections} ${sections === 1 ? "section" : "sections"}`
    : `No settings match “${query.trim()}”.`;
