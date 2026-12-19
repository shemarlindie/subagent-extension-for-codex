import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import {
  modelAllowed,
  MODELS_LIMITED,
} from "../../../../../core/shared/providers/policy.ts";
import type { NewTaskState, Worker } from "../../../../app/state/types.ts";
import type { TaskWorker } from "../../delegation.ts";
import { modelDefaults } from "../../model-defaults.ts";
import {
  compactPermissionLabel,
  permissionChipLabel,
} from "../../permission-label.ts";
import {
  compactReasoningLabel,
  reasoningChipLabel,
} from "../../setting-labels.ts";
import type { permissionField } from "../../task-permission.ts";
import { modelChipLabel } from "./model-options.ts";

type ResolvedOptions = ReturnType<typeof resolvedOptions>;

/** Why the model list, which lists every worker's models, is shorter than usual. */
function modelsFooter(workers: Worker[]) {
  if (workers.some((worker) => worker.model_discovery_error)) {
    return "Couldn't load every model list. Use More options to enter a model ID.";
  }

  return workers.some((worker) => worker.policy?.available_models)
    ? MODELS_LIMITED
    : undefined;
}

/** What the selected worker resolves to, once settings have loaded. */
export function resolvedOptions(
  newTask: NewTaskState,
  workers: Worker[],
  worker: TaskWorker,
  model: string,
) {
  const resolved = newTask.defaults
    ? modelDefaults(newTask.defaults, workers, worker, model)
    : undefined;

  const { workerInfo, providerModel, runtimeModel } = resolved ?? {};
  const models = workerInfo?.models ?? [];
  const policy = workerInfo?.policy;

  const allowed = providerModel && modelAllowed(policy, models, providerModel);

  return {
    selection: resolved,
    models,
    modelExcluded: !modelAllowed(policy, models, splitModel(model).model),
    reasoning: resolved?.providerReasoning,
    supported: resolved?.supported ?? [],
    cap: resolved?.cap,
    modelsFooter: modelsFooter(workers),
    // The model and reasoning chips edit the profile's settings, so Default
    // clears them and inherits the provider's, or the runtime default.
    model: allowed ? providerModel : runtimeModel,
  };
}

/**
 * The model, reasoning and permission in effect: abbreviated for the
 * summary (`Sonnet 5.5 · H · Ask`), in full, as the chips read them, for
 * its label, and split for a row that names the model above the rest.
 */
export function settingsSummary(
  resolved: ResolvedOptions,
  workers: Worker[],
  { options, inheritedMode }: ReturnType<typeof permissionField>,
  [model = "", reasoning = "default", permission = ""]: string[],
) {
  const modelLabel = modelChipLabel(
    resolved.models,
    workers,
    model,
    resolved.model,
  );

  const supportsReasoning = resolved.supported.length > 0;
  const reasoningShort = compactReasoningLabel(reasoning, resolved.reasoning);
  const reasoningText = reasoningChipLabel(reasoning, resolved.reasoning);
  const permissionText = permissionChipLabel(options, permission);

  // The summary names the mode an inherited choice runs.
  const runs =
    permission === "inherit" && inheritedMode
      ? permissionChipLabel(options, inheritedMode)
      : permissionText;

  const line = (parts: (string | false | undefined)[]) =>
    parts.filter(Boolean).join(" · ");

  return {
    model: modelLabel,
    /** The reasoning and permission in effect, under the model's name. */
    details: line([supportsReasoning && reasoningText, runs]),
    summary: line([
      modelLabel,
      supportsReasoning && reasoningShort,
      runs && compactPermissionLabel(runs),
    ]),
    description: line([
      modelLabel,
      supportsReasoning &&
        (reasoningShort ? `${reasoningText} reasoning` : reasoningText),
      permissionText,
    ]),
  };
}
