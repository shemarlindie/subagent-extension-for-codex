import {
  useController as useFieldController,
  useFormContext,
  type PathValue,
} from "react-hook-form";

import { settingAt } from "../../../../../core/shared/settings/setting-path.ts";
import { scalarText, titleCase } from "../../../../../core/shared/text.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { quote } from "../../../../app/state/undo-history.ts";
import type { DelegateValues } from "../../delegate-values.ts";
import { workerChoice } from "../../delegation.ts";

const SETTING_NAMES = { model: "model", reasoning_effort: "reasoning" };

/** A choice as a label: model IDs stay as written, and levels read "High". */
function choiceName(name: keyof typeof SETTING_NAMES, value: string) {
  if (!value || value === "default") return "Default";

  return name === "model" ? value : titleCase(value);
}

/**
 * How a chip's choices map onto the form, when they differ from its field:
 * `read` gives the choice the form shows, and `apply` sets the form to one.
 */
export type ChoiceBinding = {
  read: () => string;
  apply: (value: string) => void;
};

/**
 * A profile setting's field, with `choose` for the user's picks: it sets the
 * form and saves the choice as the selected profile's default. A failed save
 * shows as the form's `root.settings` error. Undo saves the previous default,
 * and puts the form back while it still shows this pick.
 */
export function useProfileChoice<Name extends "model" | "reasoning_effort">(
  name: Name,
  binding?: ChoiceBinding,
) {
  const controller = useController();

  const { getValues, setValue, setError, clearErrors } =
    useFormContext<DelegateValues>();

  const { field } = useFieldController<DelegateValues, Name>({ name });

  const read = binding?.read ?? (() => getValues(name));

  // User choices, so later default reads leave them alone. Both fields hold
  // strings, which the generic path type can't show.
  const apply =
    binding?.apply ??
    ((value: string) =>
      setValue(name, value as PathValue<DelegateValues, Name>, {
        shouldDirty: true,
      }));

  const choose = (value: string) => {
    const previous = read();
    const worker = getValues("worker");
    const { profile } = workerChoice(worker);

    apply(value);
    clearErrors("root.settings");

    // What the form shows for this pick and its undo. A saved bare model
    // reads back tagged, so the form's own reading is the one to compare.
    let shown = read();

    // Saves `to`, failing with the reason, and shows it if the form still
    // shows this pick.
    const save = async (to: string) => {
      const failure = await controller.newTasks.saveProfileSetting(
        worker,
        name,
        to,
      );

      if (failure) throw new Error(failure);
      if (read() !== shown) return;
      apply(to);
      shown = read();
    };

    // An earlier save may have failed while this one waited, so undo returns
    // to the default saved when this save starts.
    let saved: string = previous;

    const start = () => {
      const defaults = controller.newTasks.savedDefaults();

      if (defaults) {
        const setting = settingAt(
          defaults,
          `models.profiles.${profile}.${name}`,
        );

        saved = scalarText(setting) || (name === "model" ? "" : "default");
      }

      return controller.newTasks.saveProfileSetting(worker, name, value);
    };

    const saving =
      profile && previous !== value
        ? controller.undo.change(start, (failure) =>
            failure || saved === value
              ? undefined
              : {
                  label: `Set the ${titleCase(profile)} profile's ${SETTING_NAMES[name]} to ${quote(choiceName(name, value))}`,
                  undo: () => save(saved),
                  redo: () => save(value),
                },
          )
        : start();

    void saving.then((failure) => {
      if (failure) setError("root.settings", { message: failure });
    });
  };

  return { field, choose };
}
