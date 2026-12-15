import {
  modelName,
  withEffortCap,
} from "../../../../../core/shared/providers/policy.ts";
import { composerWorker } from "../../../../../panel/features/delegation/delegation.ts";
import {
  modelDefaults,
  reasoningUnknown,
} from "../../../../../panel/features/delegation/model-defaults.ts";
import { modelOptions } from "../../../../../panel/features/delegation/new-task/options/model-options.ts";
import { chooseProfileSetting } from "../../../../../panel/features/delegation/new-task/options/profile-choice.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { Action } from "../../ui/action.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { Switch } from "../../ui/switch.tsx";
import { view } from "../../ui/view.ts";
import type { NewTaskDraft } from "./new-task-draft.ts";

/** Chooses a listed model or types an ID, and the reasoning it supports. */
export function ModelFields({ draft }: { draft: NewTaskDraft }) {
  const { controller, local, state, host } = view();
  const { values, resolved, project, defaults, scope, update } = draft;
  const { workers } = project;
  const { provider, reasoning, workerInfo, supported } = resolved;
  const discoveryFailed = workerInfo?.model_discovery_error;

  // A blank model can run on another provider than the chosen one, so name the
  // model blank inherits there.
  const fallback = !values.model
    ? resolved
    : modelDefaults(
        defaults,
        workers,
        composerWorker(
          { profile: values.profile, model: "" },
          defaults,
          workers,
        ),
        "",
      );

  const inherited =
    fallback.model &&
    modelName(fallback.workerInfo?.models ?? [], fallback.model);

  const loading = draft.profiles.loading || project.pending;

  const disabled = !draft.profiles.ready;

  const models = modelOptions(workers);
  const listed = models.some(({ value }) => value === values.model);

  const key = "new-task:save-profile";
  const save = local.get(key, false);

  const choose = async (name: "model" | "reasoning_effort", value: string) => {
    draft.feedback.set();
    if (!save) return update({ [name]: value });

    const error = await chooseProfileSetting(
      controller,
      {
        read: () => ({
          ...values,
          ...controller.session.get("newTask", draft.id).draft,
        }),
        write: update,
      },
      { name, value },
    );

    if (error) draft.feedback.set(error);
    else host.notify("Profile default saved");
  };

  return (
    <Box flexDirection="column" gap="sm">
      <Switch
        id="save-profile"
        label="Save future picks as profile defaults"
        checked={save}
        disabled={disabled || !state.connected}
        onChange={(next) => local.set(key, next)}
      />
      <Choice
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
        onSelect={(model) => controller.run(() => choose("model", model))}
      />
      {!save && (
        <Labeled
          label="Model ID"
          help="Or enter a model ID or alias for this task."
        >
          <Field
            id="delegate-model-id"
            placeholder="Model ID"
            value={values.model}
            onInput={(model) => update({ model }, false)}
          />
        </Labeled>
      )}
      <Choice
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
          ],
          resolved.cap,
        )}
        onSelect={(level) =>
          controller.run(() => choose("reasoning_effort", level))
        }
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
