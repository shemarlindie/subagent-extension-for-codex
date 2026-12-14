import type { SettingsDocument } from "../../../../../panel/app/state/types.ts";
import {
  changes,
  editCount,
  editedSections,
  fieldName,
  rowFieldNames,
  sectionPaths,
  sectionsForm,
  validateAmount,
  validateModelId,
  validateText,
  type SettingSection,
  type Values,
} from "../../../../../panel/features/settings/settings-layout.ts";
import type { Panel } from "../../runtime/panel.ts";
import { view } from "../../ui/view.ts";

/** The document and values last saved here, which edits count from. */
const SAVED = "page:saved";
/** Whether a save found errors, which then show beside their fields. */
const CHECKED = "page:checked";
export const DISCARDING = "page:discarding";

type Saved = { doc: SettingsDocument; values: Values };

/** The open document, and its form as edited and as last saved. */
function formValues({
  controller,
  local,
}: Pick<Panel, "controller" | "local">) {
  const { dialog } = controller.getSnapshot();
  const settings = dialog?.kind === "settings" ? dialog.settings : undefined;
  if (!settings) return;
  const { sections, values } = settings;
  const initial = sectionsForm(sections, values);
  const form = { ...initial };
  const draft = controller.dialogs.draft("settings") ?? {};

  // A draft from an earlier opening may hold settings that are gone.
  for (const [name, value] of Object.entries(draft)) {
    if (name in initial && typeof value === "string") form[name] = value;
  }

  const saved = local.get<Saved>(SAVED);
  const baseline = saved?.doc === settings ? saved.values : initial;

  const total = sections.reduce(
    (sum, section) => sum + editCount(section, form, baseline),
    0,
  );

  return { settings, sections, initial, form, baseline, total };
}

/** Why each setting that can't be saved is refused, by field name. */
function fieldErrors(sections: SettingSection[], form: Values) {
  const errors: Values = {};

  const check = (name: string, result: string | boolean) => {
    if (typeof result === "string") errors[name] = result;
  };

  for (const row of sections.flatMap((section) => section.rows)) {
    if (row.kind === "models") {
      for (const { model } of row.scopes) {
        const name = fieldName(model.path);
        if (!model.options) check(name, validateModelId(form[name] ?? ""));
      }

      continue;
    }

    const { name, enabledName } = rowFieldNames(row);
    const value = form[name] ?? "";

    if (row.kind === "text") {
      check(name, validateText(row, value));
    } else if (row.kind === "budget" && enabledName) {
      check(name, validateAmount(row, value, form[enabledName] === "true"));
    }
  }

  return errors;
}

/** The settings form: what it shows, and what saving and leaving do. */
export function settingsForm() {
  const panel = view();
  const { controller, local, host } = panel;
  const values = formValues(panel);

  // Leaving with unsaved edits asks first.
  controller.guardDismiss(() => {
    if (!formValues(panel)?.total) return true;
    local.set(DISCARDING, true);

    return false;
  });

  if (!values) return;
  const { settings, sections, initial, form, baseline } = values;
  const errors = fieldErrors(sections, form);

  const apply = (entries: Values) => {
    controller.dialogs.saveDraft("settings", entries);
    host.redraw();
  };

  return {
    ...values,
    shown: editedSections(settings, form, initial),
    errors: local.get(CHECKED, false) ? errors : {},
    set: (name: string, value: string) => apply({ [name]: value }),
    /** Applies several values at once, such as a section's defaults. */
    apply,
    /** Puts back the saved values of the given sections. */
    revert: (shown: SettingSection[]) =>
      apply(
        Object.fromEntries(
          shown
            .flatMap(sectionPaths)
            .map((path) => [fieldName(path), baseline[fieldName(path)] ?? ""]),
        ),
      ),
    /** How many of a section's settings have unsaved edits. */
    edits: (section: SettingSection) => editCount(section, form, baseline),
    /** Saves the edits, or returns the section that holds the first error. */
    async save(): Promise<string | undefined> {
      const refused = sections.find((section) =>
        sectionPaths(section).some((path) => fieldName(path) in errors),
      );

      local.set(CHECKED, Boolean(refused));
      if (refused) return refused.id;
      const set = changes(sections, form, baseline);

      await controller.submit(
        async () => {
          if (Object.keys(set).length) {
            await controller.tool("update_settings", { set });
          }
        },
        false,
        () => {
          local.hold(SAVED, { doc: settings, values: form } satisfies Saved);
          local.set(DISCARDING, false);
        },
        false,
      );

      return undefined;
    },
  };
}

export type SettingsForm = NonNullable<ReturnType<typeof settingsForm>>;
