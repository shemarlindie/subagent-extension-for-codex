import { modelSearchKeywords } from "../../../../../core/shared/providers/metadata.ts";
import {
  splitModel,
  taggedModel,
} from "../../../../../core/shared/providers/model-provider.ts";
import { modelName } from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
import type { Worker } from "../../../../app/state/types.ts";
import { providerName } from "../../../providers/provider-name.ts";

/**
 * A model's menu option, named `label` in the menu and found by its ID
 * without the provider tag, or by its provider's search keywords. Every
 * provider has a Default, so the chip also names that one's provider, as in
 * "Codex Default".
 */
export function modelOption(value: string, label: string, workers: Worker[]) {
  const { provider, model } = splitModel(value);

  const chipLabel =
    provider && model === "default"
      ? `${providerName(provider, workers)} ${label}`
      : label;

  return {
    value,
    label,
    chipLabel,
    searchValue: model,
    keywords: modelSearchKeywords(provider),
  };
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

/** Every worker's models, tagged and grouped by provider. */
export const modelOptions = (workers: Worker[]) =>
  workers.flatMap(({ provider, models = [] }) =>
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
