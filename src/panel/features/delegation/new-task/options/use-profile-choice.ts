import {
  useController as useFieldController,
  useFormContext,
} from "react-hook-form";

import { useController } from "../../../../app/state/controller-context.tsx";
import type { DelegateValues } from "../../delegate-values.ts";
import { chooseProfileSetting, type ProfileDraft } from "./profile-choice.ts";

/**
 * A profile setting's field, with `choose` for the user's picks, which also
 * saves them as the profile's default. A failed save shows as the form's
 * `root.settings` error.
 */
export function useProfileChoice<Name extends "model" | "reasoning_effort">(
  name: Name,
) {
  const controller = useController();

  const { getValues, setValue, setError, clearErrors } =
    useFormContext<DelegateValues>();

  const { field } = useFieldController<DelegateValues, Name>({ name });

  const form = {
    read: (): ProfileDraft => ({
      profile: getValues("profile"),
      model: getValues("model"),
      reasoning_effort: getValues("reasoning_effort"),
    }),
    // User choices, so later default reads leave them alone.
    write(values: Partial<ProfileDraft>) {
      for (const [key, value] of Object.entries(values)) {
        setValue(key as keyof ProfileDraft, value, { shouldDirty: true });
      }
    },
  };

  /** Picks `value`. `label` names it in the undo message, if given. */
  const choose = (value: string, label?: string) => {
    clearErrors("root.settings");

    void chooseProfileSetting(controller, form, { name, value, label }).then(
      (failure) => {
        if (failure) setError("root.settings", { message: failure });
      },
    );
  };

  return { field, choose };
}
