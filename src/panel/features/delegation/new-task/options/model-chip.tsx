import {
  splitModel,
  taggedModel,
} from "../../../../../core/shared/providers/model-provider.ts";
import { modelName } from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import { providerName } from "../../../providers/provider-name.ts";
import { useProfileChoice } from "./use-profile-choice.ts";

type ModelChipProps = {
  /** Every enabled worker, whose models the menu lists by provider. */
  workers: Worker[];
  /** The model Default runs, by name. */
  inherited?: string;
  /** Why the list is shorter than usual. */
  footer?: string;
  loading: boolean;
  disabled: boolean;
};

/**
 * A model's menu option, named `label` in the menu and found by its ID
 * without the provider tag. Every provider has a Default, so the chip also
 * names that one's provider, as in "Codex Default".
 */
function modelOption(value: string, label: string, workers: Worker[]) {
  const { provider, model } = splitModel(value);

  const chipLabel =
    provider && model === "default"
      ? `${providerName(provider, workers)} ${label}`
      : label;

  return { value, label, chipLabel, searchValue: model };
}

/**
 * The chip's text for a model choice, tagged or bare, by name. Blank reads as
 * the inherited model.
 */
export function modelChipLabel(
  models: ModelChoice[],
  workers: Worker[],
  value: string,
  inherited?: string,
) {
  if (value) {
    return modelOption(
      value,
      modelName(models, splitModel(value).model),
      workers,
    ).chipLabel;
  }

  return inherited ? modelName(models, inherited) : "Default model";
}

/**
 * Chooses a discovered model from any enabled provider, tagged with that
 * provider, which the task then runs on. The ungrouped Default clears it, while
 * a provider's own Default is a model like any other. Custom model IDs and
 * aliases remain available in the Advanced task dialog.
 */
export function ModelChip({
  workers,
  inherited,
  footer,
  loading,
  disabled,
}: ModelChipProps) {
  const { field, choose } = useProfileChoice("model");
  const { value } = field;

  const options = workers.flatMap(({ provider, models = [] }) =>
    models.map((model) => ({
      ...modelOption(
        taggedModel(provider, model.value),
        model.displayName,
        workers,
      ),
      description: model.description,
      group: providerName(provider, workers),
    })),
  );

  const custom = value && !options.some((option) => option.value === value);

  // The undo message names the pick as the chip does.
  const pick = (picked: string) =>
    choose(picked, options.find((item) => item.value === picked)?.chipLabel);

  return (
    <ChipSelect
      id="new-task-model"
      label="Model"
      searchable
      itemsLabel="models"
      value={value}
      onValueChange={pick}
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
        ...(custom
          ? [modelOption(value, splitModel(value).model, workers)]
          : []),
      ]}
    />
  );
}
