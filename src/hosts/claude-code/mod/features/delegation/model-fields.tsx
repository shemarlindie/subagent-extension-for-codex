import {
  modelName,
  withEffortCap,
} from "../../../../../core/shared/providers/policy.ts";
import { advancedWorker } from "../../../../../panel/features/delegation/delegation.ts";
import {
  modelDefaults,
  reasoningUnknown,
} from "../../../../../panel/features/delegation/model-defaults.ts";
import { modelOptions } from "../../../../../panel/features/delegation/new-task/options/model-options.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { Action } from "../../ui/action.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { view } from "../../ui/view.ts";
import type { DelegateFieldProps } from "./delegate-form.tsx";

/** Chooses a listed model or types an ID, and the reasoning it supports. */
export function ModelFields({ dialog, draft }: DelegateFieldProps) {
  const { controller } = view();
  const { values, worker, project, defaults, scope, update } = draft;
  const { statuses } = dialog;
  const { workers } = project;
  const resolved = modelDefaults(defaults, workers, worker, values.model);
  const { provider, reasoning, workerInfo, supported } = resolved;
  const discoveryFailed = workerInfo?.model_discovery_error;

  // A blank model can run on another provider than the chosen one, so name the
  // model blank inherits there.
  const fallback = modelDefaults(
    defaults,
    workers,
    advancedWorker({ profile: values.profile, model: "" }, defaults, workers),
    "",
  );

  const inherited =
    fallback.model &&
    modelName(fallback.workerInfo?.models ?? [], fallback.model);

  const loading =
    statuses.workers === "loading" ||
    statuses.settings === "loading" ||
    project.pending;

  const disabled =
    statuses.workers !== "ready" || statuses.settings !== "ready";

  const models = modelOptions(workers);
  const listed = models.some(({ value }) => value === values.model);

  return (
    <Box flexDirection="column" gap="xs">
      <Choice
        id="delegate-model"
        label="Model"
        value={values.model}
        loading={loading}
        disabled={disabled}
        options={[
          {
            value: "",
            label: `Default (${inherited || "the worker's default"})`,
          },
          ...models.map(({ value, label, group }) => ({
            value,
            label: `${group} · ${label}`,
          })),
          ...(listed || !values.model
            ? []
            : [{ value: values.model, label: values.model }]),
        ]}
        onSelect={(model) => update({ model })}
      />
      <Labeled label="Model ID" help="Or enter a model ID or alias.">
        <Field
          id="delegate-model-id"
          placeholder="Model ID"
          value={values.model}
          onInput={(model) => update({ model })}
        />
      </Labeled>
      <Choice
        id="delegate-reasoning"
        label="Reasoning"
        value={values.reasoning_effort}
        loading={loading}
        disabled={disabled}
        options={withEffortCap(
          [
            {
              value: "default",
              label: reasoning ? `Default (${reasoning})` : "Default",
            },
            ...supported.map((level) => ({ value: level, label: level })),
            // A choice the model lacks stays visible until it is corrected.
            ...(values.reasoning_effort &&
            values.reasoning_effort !== "default" &&
            !supported.some((level) => level === values.reasoning_effort)
              ? [
                  {
                    value: values.reasoning_effort,
                    label: `${values.reasoning_effort} (unsupported by ${provider})`,
                  },
                ]
              : []),
          ],
          resolved.cap,
        )}
        onSelect={(reasoning_effort) => update({ reasoning_effort })}
      />
      <Box columnGap="sm" alignItems="center">
        <Help>
          Runs on {providerName(provider, workers)}.
          {discoveryFailed ? " The model list is unavailable." : ""}
          {reasoningUnknown(resolved)
            ? " Reasoning support for this model is unknown."
            : ""}
        </Help>
        {discoveryFailed && (
          <Action
            id="delegate-models-retry"
            label="Retry model list"
            quiet
            onPress={() =>
              controller.projectWorkerReads.load(scope ?? "", true)
            }
          />
        )}
      </Box>
    </Box>
  );
}
