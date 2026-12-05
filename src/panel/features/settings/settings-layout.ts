import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import type {
  HelpPart,
  ModelScope,
  ProseSetting,
  SettingRow,
  SettingSection,
} from "../../../core/shared/settings/settings-document.ts";
import { withSetting } from "../../../core/shared/settings/settings-schema.ts";
import { scalarText } from "../../../core/shared/text.ts";

/** Form logic for the settings dialog: values in and out, summaries, resets. */

export type { HelpPart, ModelScope, ProseSetting, SettingRow, SettingSection };

/** Form state keeps every value as a string, keyed by `fieldName`. */
export type Values = Record<string, string>;

/**
 * A setting's form field and DOM ID part. Keys never contain `-`, so the form
 * stays flat and IDs need no CSS escaping: `task.worker_profile` is
 * `task-worker_profile`.
 */
export const fieldName = (path: string) => path.replaceAll(".", "-");

/** Each group counts as one edit: a row, one budget, or one model scope. */
function fieldGroups(row: SettingRow): {
  path: string;
  kind?: "switch" | "amount" | "effort";
}[][] {
  if (row.kind === "models") {
    return row.scopes.map(({ model, effort, instructions }) => [
      model,
      { path: effort.path, kind: "effort" },
      ...(instructions ? [instructions] : []),
    ]);
  }

  if (row.kind === "budget") {
    return [
      [
        { path: `${row.path}.enabled`, kind: "switch" },
        { path: `${row.path}.amount`, kind: "amount" },
      ],
    ];
  }

  return [
    [{ path: row.path, kind: row.kind === "switch" ? "switch" : undefined }],
  ];
}

/** A budget's switch sits beside its amount input. */
export function rowFieldNames(row: Exclude<SettingRow, { kind: "models" }>) {
  return row.kind === "budget"
    ? {
        name: fieldName(`${row.path}.amount`),
        enabledName: fieldName(`${row.path}.enabled`),
      }
    : { name: fieldName(row.path) };
}

export const sectionPaths = (section: SettingSection) =>
  section.rows.flatMap((row) =>
    fieldGroups(row)
      .flat()
      .map(({ path }) => path),
  );

/** Convert service values to the flat strings that settings forms persist. */
export function sectionsForm(
  sections: SettingSection[],
  values: unknown,
): Values {
  const form: Values = {};

  for (const row of sections.flatMap((section) => section.rows)) {
    for (const { path, kind } of fieldGroups(row).flat()) {
      const value = settingAt(values, path);

      form[fieldName(path)] =
        row.kind === "switch"
          ? String(value === true)
          : scalarText(value, kind === "effort" ? "default" : "");
    }
  }

  return form;
}

/** Whether any of the given form entries differ from `form`. */
export const differs = (entries: Values, form: Values) =>
  Object.entries(entries).some(([key, value]) => form[key] !== value);

/**
 * `values` with the form's entries that differ from `initial` written in. A
 * blank budget amount keeps the saved one, so turning a limit off or on never
 * loses it.
 */
export function editedValues(
  values: Record<string, unknown>,
  sections: SettingSection[],
  form: Values,
  initial: Values,
) {
  for (const row of sections.flatMap((section) => section.rows)) {
    for (const { path, kind } of fieldGroups(row).flat()) {
      const name = fieldName(path);
      const value = form[name];

      if (value === undefined || value === initial[name]) continue;

      let edited: string | number | boolean = value;

      if (kind === "amount") {
        if (value === "") continue;
        edited = Number(value);
      } else if (kind === "switch") {
        edited = value === "true";
      }

      values = withSetting(values, path, edited);
    }
  }

  return values;
}

/** The nested update for edited settings only. */
export const changes = (
  sections: SettingSection[],
  form: Values,
  initial: Values,
) => editedValues({}, sections, form, initial);

/** How many of a section's rows or model scopes have unsaved edits. */
export function editCount(
  section: SettingSection,
  form: Values,
  initial: Values,
) {
  return section.rows
    .flatMap(fieldGroups)
    .filter((group) =>
      group.some(
        ({ path }) => form[fieldName(path)] !== initial[fieldName(path)],
      ),
    ).length;
}

/** The selected section, or the first section when the saved choice is stale. */
export function activeSection(
  selection: string,
  sections: ReadonlyArray<Pick<SettingSection, "id">>,
): string | undefined {
  const ids = new Set(sections.map((section) => section.id));

  return (ids.has(selection) ? selection : undefined) ?? sections[0]?.id;
}

export const helpId = (path: string) => `setting-${fieldName(path)}-help`;
