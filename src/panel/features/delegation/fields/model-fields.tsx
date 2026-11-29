import { memo } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import { withEffortCap } from "../../../../core/shared/providers/policy.ts";
import { reasoningLevels } from "../../../../core/shared/tasks/reasoning.ts";
import type { Defaults, Worker } from "../../../app/state/types.ts";
import { AsyncControl } from "../../../shared/forms/async-control.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import { pendingPlaceholder, type DelegateValues } from "../delegate-values.ts";
import { modelDefaults, validateReasoning } from "../model-defaults.ts";
import { ModelAutocomplete } from "./model-autocomplete.tsx";

interface ModelFieldsProps {
  form: UseFormReturn<DelegateValues>;
  defaults: Defaults;
  workers: Worker[];
  settingsReady?: boolean;
  workersReady?: boolean;
  settingsLoading?: boolean;
  workersLoading?: boolean;
}

export const ModelFields = memo(function ModelFields({
  form: { control },
  defaults,
  workers,
  settingsReady = true,
  workersReady = true,
  settingsLoading = false,
  workersLoading = false,
}: ModelFieldsProps) {
  const [worker, selectedModel, selectedEffort] = useWatch({
    control,
    name: ["worker", "model", "reasoning_effort"],
  });

  const resolved = modelDefaults(defaults, workers, worker, selectedModel);

  const { provider, model, reasoning, workerInfo, metadata, supported } =
    resolved;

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
        Leave blank to use {model || "the worker's default"}. Choose a model
        from the list or enter a model ID or alias.
        {workerInfo?.model_discovery_error &&
          ` ${workerInfo.model_discovery_error}`}
        {(!metadata ||
          (metadata.supportsEffort !== false &&
            metadata.supportedEffortLevels === undefined)) &&
          " Reasoning support for this model is unknown."}
      </p>
    </div>
  );
});
