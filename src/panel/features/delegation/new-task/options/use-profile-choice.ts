import {
  useController as useFieldController,
  useFormContext,
  type PathValue,
} from "react-hook-form";

import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import { settingAt } from "../../../../../core/shared/settings/setting-path.ts";
import { scalarText, titleCase } from "../../../../../core/shared/text.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { quote } from "../../../../app/state/undo-history.ts";
import type { DelegateValues } from "../../delegate-values.ts";

const SETTING_NAMES = { model: "model", reasoning_effort: "reasoning" };

/** The draft fields a pick's undo can put back. */
const DRAFT_FIELDS = ["profile", "model", "reasoning_effort"] as const;

type Draft = Pick<DelegateValues, (typeof DRAFT_FIELDS)[number]>;

/**
 * A choice as a label, when the chip gives none: models read as their ID,
 * and levels read "High".
 */
function choiceName(name: keyof typeof SETTING_NAMES, value: string) {
  if (!value || value === "default") return "Default";

  return name === "model" ? splitModel(value).model : titleCase(value);
}

/**
 * A profile setting's field, with `choose` for the user's picks: it sets the
 * form and saves the choice as the selected profile's default. A failed save
 * shows as the form's `root.settings` error.
 *
 * Undo saves the previous default and puts the draft back as it was before
 * the pick, while the draft still shows the pick on the same profile. A model
 * pick's undo also restores reasoning, which the new model may have reset.
 */
export function useProfileChoice<Name extends "model" | "reasoning_effort">(
  name: Name,
) {
  const controller = useController();

  const { getValues, setValue, setError, clearErrors } =
    useFormContext<DelegateValues>();

  const { field } = useFieldController<DelegateValues, Name>({ name });

  // Fields this setting's undo restores, and the ones that tell whether the
  // draft still shows the pick.
  const restored: (keyof Draft)[] =
    name === "model" ? [...DRAFT_FIELDS] : [name];

  const compared: (keyof Draft)[] = ["profile", name];

  const draft = (): Draft => ({
    profile: getValues("profile"),
    model: getValues("model"),
    reasoning_effort: getValues("reasoning_effort"),
  });

  // User choices, so later default reads leave them alone.
  const set = (values: Partial<Draft>) => {
    for (const [key, value] of Object.entries(values)) {
      setValue(key as keyof Draft, value, { shouldDirty: true });
    }
  };

  const savedSetting = (profile: string) => {
    const defaults = controller.newTasks.savedDefaults();
    if (!defaults) return undefined;

    const setting = settingAt(defaults, `models.profiles.${profile}.${name}`);

    return scalarText(setting) || (name === "model" ? "" : "default");
  };

  /** Picks `value`. `label` names it in the undo message, if given. */
  const choose = (value: string, label?: string) => {
    const before = draft();
    const { profile } = before;

    // Both fields hold strings, which the generic path type can't show.
    setValue(name, value as PathValue<DelegateValues, Name>, {
      shouldDirty: true,
    });

    clearErrors("root.settings");

    const after = draft();

    // Saves `to`, failing with the reason, then moves the draft from one
    // snapshot to the other if it still shows the first.
    const save = async (to: string, from: Draft, next: Draft) => {
      const failure = await controller.newTasks.saveProfileSetting(
        profile,
        name,
        to,
      );

      if (failure) throw new Error(failure);

      const current = draft();
      if (compared.some((key) => current[key] !== from[key])) return;

      set(Object.fromEntries(restored.map((key) => [key, next[key]])));
    };

    // An earlier save may have failed while this one waited, so undo returns
    // to the default saved when this save starts.
    let saved = (profile && savedSetting(profile)) ?? value;

    const start = () => {
      saved = (profile && savedSetting(profile)) ?? saved;

      return controller.newTasks.saveProfileSetting(profile, name, value);
    };

    const changed = DRAFT_FIELDS.some((key) => before[key] !== after[key]);

    const saving =
      profile && changed
        ? controller.undo.change(start, (failure) =>
            failure || saved === value
              ? undefined
              : {
                  label: `Set the ${titleCase(profile)} profile's ${SETTING_NAMES[name]} to ${quote(label ?? choiceName(name, value))}`,
                  undo: () => save(saved, after, before),
                  redo: () => save(value, before, after),
                },
          )
        : start();

    void saving.then((failure) => {
      if (failure) setError("root.settings", { message: failure });
    });
  };

  return { field, choose };
}
