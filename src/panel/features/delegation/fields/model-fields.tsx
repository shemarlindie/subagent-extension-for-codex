import { memo, useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import {
  modelProvider,
  taggedModel,
} from "../../../../core/shared/providers/model-provider.ts";
import { withEffortCap } from "../../../../core/shared/providers/policy.ts";
import { reasoningLevels } from "../../../../core/shared/tasks/reasoning.ts";
import type { Defaults, Worker } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { AsyncControl } from "../../../shared/forms/async-control.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import { providerName } from "../../providers/provider-name.ts";
import { pendingPlaceholder, type DelegateValues } from "../delegate-values.ts";
import { modelWorker, profileWorker, workerChoice } from "../delegation.ts";
import { modelDefaults, validateReasoning } from "../model-defaults.ts";
import { ModelAutocomplete } from "./model-autocomplete.tsx";

interface ModelFieldsProps {
  form: UseFormReturn<DelegateValues>;
  defaults: Defaults;
  workers: Worker[];
  retryCatalog: () => Promise<void>;
  settingsReady?: boolean;
  workersReady?: boolean;
  settingsLoading?: boolean;
  workersLoading?: boolean;
}

/**
 * Every worker's models under its provider's name. Blank stands for Default.
 * An ID another provider also lists is tagged, so choosing it keeps its
 * provider.
 */
function modelGroups(workers: Worker[]) {
  return workers.flatMap(({ provider, models = [] }) => {
    const items = models
      .filter((model) => model.value !== "default")
      .map((model) =>
        modelProvider(model.value, workers) === provider
          ? model
          : { ...model, value: taggedModel(provider, model.value) },
      );

    return items.length
      ? [{ value: providerName(provider, workers), items }]
      : [];
  });
}

export const ModelFields = memo(function ModelFields({
  form,
  defaults,
  workers,
  retryCatalog,
  settingsReady = true,
  workersReady = true,
  settingsLoading = false,
  workersLoading = false,
}: ModelFieldsProps) {
  const { control } = form;
  const [retrying, setRetrying] = useState(false);

  const [worker, selectedModel, selectedEffort] = useWatch({
    control,
    name: ["worker", "model", "reasoning_effort"],
  });

  const resolved = modelDefaults(defaults, workers, worker, selectedModel);

  const { provider, model, reasoning, workerInfo, metadata, supported } =
    resolved;

  function retry() {
    setRetrying(true);
    void retryCatalog().finally(() => setRetrying(false));
  }

  // A model one provider lists moves the task to it. Cleared, the task
  // returns to the profile's provider. Other IDs keep the current one.
  function modelChanged(value: string) {
    const current = form.getValues("worker");

    const next = value.trim()
      ? modelWorker(current, value.trim(), workers)
      : profileWorker(workerChoice(current).profile ?? "", defaults, workers);

    // A user choice, so later default reads leave it alone.
    if (next !== current) form.setValue("worker", next, { shouldDirty: true });
  }

  return (
    <div className="two task-model-fields">
      <div>
        <Field id="model" label="Model">
          <AsyncControl
            loading={workersLoading || (settingsLoading && !selectedModel)}
            label="Loading model defaults and available models"
          >
            <ModelAutocomplete
              control={control}
              groups={modelGroups(workers)}
              onModelChange={modelChanged}
              models={workerInfo?.models ?? []}
              policy={workerInfo?.policy}
              placeholder={
                settingsReady
                  ? model || "Worker default"
                  : pendingPlaceholder(settingsLoading)
              }
              describedBy="model-help"
              disabled={!settingsReady || !workersReady}
            />
          </AsyncControl>
        </Field>
      </div>
      <div>
        <Field id="reasoning-effort" label="Reasoning">
          <FormSelect
            control={control}
            name="reasoning_effort"
            id="reasoning-effort"
            label="Reasoning"
            disabled={!settingsReady || !workersReady}
            loading={
              workersLoading ||
              (settingsLoading &&
                (!selectedEffort || selectedEffort === "default"))
            }
            loadingLabel="Loading reasoning options"
            placeholder={
              !settingsReady && !selectedEffort
                ? pendingPlaceholder(settingsLoading)
                : undefined
            }
            rules={{ validate: (value) => validateReasoning(value, resolved) }}
            options={withEffortCap(
              [
                {
                  value: "default",
                  label: reasoning
                    ? `Use default (${reasoning})`
                    : "Use default",
                },
                // Stable options preserve the draft when switching providers or correcting an effort.
                ...reasoningLevels.map((level) => ({
                  value: level,
                  label: supported.some((item) => item === level)
                    ? level
                    : `${level} (unsupported by ${provider})`,
                })),
              ],
              resolved.cap,
            )}
          />
        </Field>
      </div>
      <p id="model-help" className="help">
        Runs on {providerName(provider, workers)}. Leave blank to use{" "}
        {model || "the worker's default"}.{" "}
        {workerInfo?.model_discovery_error ? (
          <>
            The model list is unavailable. Enter a model ID or alias.{" "}
            <Button
              variant="text"
              underline
              disabled={retrying}
              onClick={retry}
            >
              {retrying ? "Retrying…" : "Retry model list"}
            </Button>
          </>
        ) : (
          "Choose a model from the list or enter a model ID or alias."
        )}
        {!workerInfo?.model_discovery_error &&
          (!metadata ||
            (metadata.supportsEffort !== false &&
              metadata.supportedEffortLevels === undefined)) &&
          " Reasoning support for this model is unknown."}
      </p>
    </div>
  );
});
