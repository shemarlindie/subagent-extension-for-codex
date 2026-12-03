import {
  useController as useFieldController,
  useFormContext,
} from "react-hook-form";

import { titleCase } from "../../../../../core/shared/text.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import type { Defaults } from "../../../settings/types.ts";
import { workerProfileIconName } from "../../../tasks/list/worker-profile-icon.tsx";
import type { DelegateValues } from "../../delegate-values.ts";
import { workerProfiles } from "../../delegation.ts";
import { profileValues } from "../new-task-values.ts";

type ProfileChipProps = {
  workers: Worker[];
  defaults?: Defaults;
  loading: boolean;
  disabled: boolean;
};

/**
 * Chooses the worker profile. A profile works as a preset: choosing one
 * returns model and reasoning to its saved settings, so the task runs on the
 * provider of its saved model, and `useWorkerPermissions` returns the
 * permission mode to its default.
 */
export function ProfileChip({
  workers,
  defaults,
  loading,
  disabled,
}: ProfileChipProps) {
  const { setValue } = useFormContext<DelegateValues>();

  const { field } = useFieldController<DelegateValues, "profile">({
    name: "profile",
  });

  const choose = (profile: string) => {
    const values = profileValues(profile, defaults, workers);

    field.onChange(profile);
    setValue("model", values.model);
    setValue("reasoning_effort", values.reasoning_effort);
  };

  return (
    <ChipSelect
      id="new-task-profile"
      label="Profile"
      value={field.value}
      onValueChange={choose}
      loading={loading}
      disabled={disabled}
      iconOnly
      options={workerProfiles(workers).map((profile) => ({
        value: profile,
        label: titleCase(profile),
        icon: workerProfileIconName(profile),
      }))}
    />
  );
}
