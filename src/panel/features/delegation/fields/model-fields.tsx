import { memo, useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import { taggedModel } from "../../../../core/shared/providers/model-provider.ts";
import { withEffortCap } from "../../../../core/shared/providers/policy.ts";
import { reasoningLevels } from "../../../../core/shared/tasks/reasoning.ts";
import type { Defaults, Worker } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { AsyncControl } from "../../../shared/forms/async-control.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import { providerName } from "../../providers/provider-name.ts";
import { pendingPlaceholder, type DelegateValues } from "../delegate-values.ts";
import { advancedWorker } from "../delegation.ts";
import { modelDefaults, validateReasoning } from "../model-defaults.ts";
import { ModelAutocomplete } from "./model-autocomplete.tsx";

interface ModelFieldsProps {
  form: UseFormReturn<DelegateValues>;
  /** The `provider:profile` worker the form places the task on. */
  worker: string;
  defaults: Defaults;
  workers: Worker[];
  retryCatalog: () => Promise<void>;
  settingsReady?: boolean;
  workersReady?: boolean;
  settingsLoading?: boolean;
  workersLoading?: boolean;
}

/**
 * Every worker's models under its provider's name, tagged with that provider
 * as the composer and settings save them. A provider's Default is listed too,
 * as the composer lists it, while blank inherits the profile's model.
 */
function modelGroups(workers: Worker[]) {
  return workers.flatMap(({ provider, models = [] }) => {
    const items = models.map((model) => ({
      ...model,
      value: taggedModel(provider, model.value),
    }));

    return items.length
      ? [{ value: providerName(provider, workers), items }]
      : [];
  });
}

export const ModelFields = memo(function ModelFields({
  form,
  worker,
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

  const [profile, selectedModel, selectedEffort] = useWatch({
    control,
    name: ["profile", "model", "reasoning_effort"],
  });

  const resolved = modelDefaults(defaults, workers, worker, selectedModel);

  const { provider, reasoning, workerInfo, metadata, supported } = resolved;

  // A blank model can run on another provider than the typed one, so the
  // placeholder and help name the model blank inherits there.
  const inherited = modelDefaults(
    defaults,
    workers,
    advancedWorker({ profile, model: "" }, defaults, workers),
    "",
  ).model;

  function retry() {
    setRetrying(true);
    void retryCatalog().finally(() => setRetrying(false));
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
              models={workerInfo?.models ?? []}
              policy={workerInfo?.policy}
              placeholder={
                settingsReady
                  ? inherited || "Worker default"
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
        {inherited || "the worker's default"}.{" "}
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
