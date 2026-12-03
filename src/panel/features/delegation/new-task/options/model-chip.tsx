import { useFormContext, useWatch } from "react-hook-form";

import {
  modelProvider,
  splitModel,
  taggedModel,
} from "../../../../../core/shared/providers/model-provider.ts";
import { modelName } from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import { providerName } from "../../../providers/provider-name.ts";
import type { DelegateValues } from "../../delegate-values.ts";
import { workerChoice } from "../../delegation.ts";
import { useProfileChoice, type ChoiceBinding } from "./use-profile-choice.ts";

type ModelChipProps = {
  /** Every enabled worker, whose models the menu lists by provider. */
  workers: Worker[];
  /** The provider Default runs on. */
  defaultProvider: string;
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
 * The chip's choices are models tagged with their provider, and choosing one
 * moves the task to that provider. Default clears the model and returns to
 * the default provider.
 */
function useModelBinding(
  workers: Worker[],
  defaultProvider: string,
): ChoiceBinding {
  const { getValues, setValue } = useFormContext<DelegateValues>();

  return {
    read: () => {
      const model = getValues("model");

      return model
        ? taggedModel(workerChoice(getValues("worker")).provider, model)
        : "";
    },
    apply: (value) => {
      const { profile = "" } = workerChoice(getValues("worker"));
      const { model } = splitModel(value);

      // As at start, a model no provider owns runs on the default provider.
      // That covers Default and an undo to a bare saved model.
      const provider = modelProvider(value, workers) ?? defaultProvider;

      // User choices, so later default reads leave them alone.
      setValue("worker", `${provider}:${profile}`, { shouldDirty: true });
      setValue("model", model, { shouldDirty: true });
    },
  };
}

/**
 * Chooses a discovered model from any enabled provider, or the inherited
 * default. Custom model IDs and aliases remain available in the Advanced
 * task dialog.
 */
export function ModelChip({
  workers,
  defaultProvider,
  inherited,
  footer,
  loading,
  disabled,
}: ModelChipProps) {
  const binding = useModelBinding(workers, defaultProvider);
  const { choose } = useProfileChoice("model", binding);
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
