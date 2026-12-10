import { useMemo, useState } from "react";
import { useWatch } from "react-hook-form";

import { settingsSections } from "../../../core/shared/settings/settings-document.ts";
import type { SettingsDocument } from "../../app/state/types.ts";
import { usePersistedDialogForm } from "../../shared/forms/use-persisted-dialog-form.ts";
import {
  editCount,
  editedSections,
  sectionsForm,
  type Values,
} from "./settings-layout.ts";

// While settings load, only rows independent of the enabled providers are known.
let placeholders: ReturnType<typeof settingsSections> | undefined;

const loadingSections = () =>
  (placeholders ??= settingsSections({
    values: {},
    providers: [],
    catalogs: [],
  }));

/** Bind the editable section definitions and defaults to a stable form baseline. */
export function useEditableSettings(settings?: SettingsDocument) {
  const sections = useMemo(
    () => settings?.sections ?? [],
    [settings?.sections],
  );

  const initial = useMemo<Values>(
    () => sectionsForm(sections, settings?.values ?? {}),
    [sections, settings?.values],
  );

  const fields = usePersistedDialogForm<Values>("settings", initial, {
    ready: Boolean(settings),
  });

  const [saved, setSaved] = useState<{
    doc: SettingsDocument;
    values: Values;
  }>();

  const baseline = saved && saved.doc === settings ? saved.values : initial;
  const watched = useWatch({ control: fields.control });

  const form = useMemo(
    () => ({ ...initial, ...watched }) as Values,
    [initial, watched],
  );

  const shownSections = useMemo(
    () =>
      settings ? editedSections(settings, form, initial) : loadingSections(),
    [settings, form, initial],
  );

  const edits = sections.map((section) => editCount(section, form, baseline));

  const total = edits.reduce((sum, count) => sum + count, 0);

  return {
    sections,
    fields,
    baseline,
    saved: (submitted: Values) =>
      settings && setSaved({ doc: settings, values: submitted }),
    form,
    shownSections,
    edits,
    total,
  };
}
