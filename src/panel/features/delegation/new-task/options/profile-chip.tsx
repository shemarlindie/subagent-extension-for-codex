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
import { profileWorker, workerChoice } from "../../delegation.ts";
import { profileValues } from "../new-task-values.ts";

type ProfileChipProps = {
  workers: Worker[];
  defaults?: Defaults;
  loading: boolean;
  disabled: boolean;
};

/**
 * Chooses the worker profile. A profile works as a preset: choosing one
 * runs on the provider its saved model belongs to, returns model and
 * reasoning to its saved settings, and `useWorkerPermissions` returns the
 * permission mode to its default.
 */
export function ProfileChip({
  workers,
  defaults,
  loading,
  disabled,
}: ProfileChipProps) {
  const { setValue } = useFormContext<DelegateValues>();

  const { field } = useFieldController<DelegateValues, "worker">({
    name: "worker",
  });

  const choose = (profile: string) => {
    if (!defaults) return;

    const worker = profileWorker(profile, defaults, workers);
    const values = profileValues(worker, defaults, workers);

    field.onChange(worker);
    setValue("model", values.model);
    setValue("reasoning_effort", values.reasoning_effort);
  };

  const profiles = [...new Set(workers.flatMap((worker) => worker.profiles))];

  return (
    <ChipSelect
      id="new-task-profile"
      label="Profile"
      value={workerChoice(field.value).profile ?? ""}
      onValueChange={choose}
      loading={loading}
      disabled={disabled}
      iconOnly
      options={profiles.map((profile) => ({
        value: profile,
        label: titleCase(profile),
        icon: workerProfileIconName(profile),
      }))}
    />
  );
}
