import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import { modelOption, modelOptions } from "./model-options.ts";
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

  const options = modelOptions(workers);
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
