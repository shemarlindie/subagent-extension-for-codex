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
import { profileValues } from "../new-task-values.ts";

type ProfileChipProps = {
  workers: Worker[];
  defaults?: Defaults;
  loading: boolean;
  disabled: boolean;
};

/**
 * Chooses the worker profile. A profile works as a preset: choosing one
 * returns model and reasoning to that profile's saved settings, and
 * `useWorkerPermissions` returns the permission mode to its default.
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

  const multipleProviders = workers.length > 1;

  const choose = (worker: string) => {
    const values = profileValues(worker, defaults);

    field.onChange(worker);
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
      options={workers.flatMap((worker) =>
        worker.profiles.map((profile) => {
          const label = titleCase(profile);

          return {
            value: `${worker.provider}:${profile}`,
            label: multipleProviders ? `${worker.provider} · ${label}` : label,
            chipLabel: label,
            icon: workerProfileIconName(profile),
          };
        }),
      )}
    />
  );
}
