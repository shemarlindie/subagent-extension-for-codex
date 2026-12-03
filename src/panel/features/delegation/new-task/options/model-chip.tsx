import { useFormContext, useWatch } from "react-hook-form";

import {
  splitModel,
  taggedModel,
} from "../../../../../core/shared/providers/model-provider.ts";
import { modelName } from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import { providerName } from "../../../providers/provider-name.ts";
import type { Defaults } from "../../../settings/types.ts";
import type { DelegateValues } from "../../delegate-values.ts";
import { taskWorker, workerChoice } from "../../delegation.ts";
import { useProfileChoice } from "./use-profile-choice.ts";

type ModelChipProps = {
  /** Every enabled worker, whose models the menu lists by provider. */
  workers: Worker[];
  /** Saved settings, which place a choice on its provider. */
  defaults?: Defaults;
  /** The model Default runs, by name. */
  inherited?: string;
  /** Why the list is shorter than usual. */
  footer?: string;
  loading: boolean;
  disabled: boolean;
};

/** The chip's text for a model choice; blank reads as the inherited model. */
export function modelChipLabel(
  models: ModelChoice[],
  value: string,
  inherited?: string,
) {
  if (value) return modelName(models, value);

  return inherited ? modelName(models, inherited) : "Default model";
}

/**
 * Applies a chip choice: a model tagged with its provider, or Default,
 * which clears it. The choice becomes the profile's model, so the task
 * moves to the provider a start would then run it on.
 */
function useModelApply(workers: Worker[], defaults?: Defaults) {
  const { getValues, setValue } = useFormContext<DelegateValues>();

  return (value: string) => {
    if (!defaults) return;

    const { profile = "" } = workerChoice(getValues("worker"));

    const worker = taskWorker(defaults, workers, {
      profile,
      profileModel: value,
    });

    // User choices, so later default reads leave them alone.
    setValue("worker", worker, { shouldDirty: true });
    setValue("model", splitModel(value).model, { shouldDirty: true });
  };
}

/**
 * Chooses a discovered model from any enabled provider, or the inherited
 * default. Custom model IDs and aliases remain available in the Advanced
 * task dialog.
 */
export function ModelChip({
  workers,
  defaults,
  inherited,
  footer,
  loading,
  disabled,
}: ModelChipProps) {
  const { choose } = useProfileChoice(
    "model",
    useModelApply(workers, defaults),
  );

  const { control } = useFormContext<DelegateValues>();
  const [worker, model] = useWatch({ control, name: ["worker", "model"] });

  const value = model ? taggedModel(workerChoice(worker).provider, model) : "";

  const options = workers.flatMap(({ provider, models = [] }) =>
    models.map((model) => ({
      value: taggedModel(provider, model.value),
      label: model.displayName,
      description: model.description,
      group: providerName(provider, workers),
    })),
  );

  const custom = value && !options.some((option) => option.value === value);

  return (
    <ChipSelect
      id="new-task-model"
      label="Model"
      value={value}
      onValueChange={choose}
      loading={loading}
      disabled={disabled}
      footer={footer}
      options={[
        {
          value: "",
          label: inherited ? `Default (${inherited})` : "Default",
          chipLabel: inherited ?? "Default model",
        },
        ...options,
        ...(custom ? [{ value, label: model }] : []),
      ]}
    />
  );
}
