import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { splitModel } from "../../../core/shared/providers/model-provider.ts";
import {
  aboveEffortCap,
  effortCapReason,
  modelAllowed,
  modelReasoning,
  runtimeDefault,
} from "../../../core/shared/providers/policy.ts";
import type {
  ModelChoice,
  ProviderPolicy,
} from "../../../core/shared/providers/types.ts";
import { resolveModelDefaults } from "../../../core/shared/settings/model-defaults.ts";
import {
  MODEL_ID_TOO_LONG,
  modelIdFits,
} from "../../../core/shared/tasks/model.ts";
import { reasoningLevels } from "../../../core/shared/tasks/reasoning.ts";
import type { Defaults, Worker } from "../../app/state/types.ts";
import type { TaskWorker } from "./delegation.ts";

/**
 * What a worker choice inherits when its model and reasoning are left at
 * default: the profile's setting, then the provider's, then the runtime
 * default the Default entry reports, which includes managed defaults.
 * `providerModel` and `providerReasoning` skip the profile's setting. The
 * runtime model is a name, as it has no value of its own. A saved level the
 * model doesn't support is skipped. The reasoning the model that runs has by
 * default fills in next, where the model supports it. Also returns the
 * selected model's metadata and its supported effort levels.
 */
export function modelDefaults(
  defaults: Defaults,
  workers: Worker[],
  { provider, profile, info: workerInfo }: TaskWorker,
  selectedModel: string,
) {
  const policy = workerInfo?.policy;
  const saved = resolveModelDefaults(defaults, { provider, profile }, workers);

  // Blank uses Default, including a model set by managed policy. The worker
  // already follows a tagged model's provider.
  const runs =
    splitModel(selectedModel.trim()).model || saved.model || "default";

  const models = workerInfo?.models ?? [];

  const { metadata, levels, allows, preferred, cap } = modelReasoning(
    models,
    runs,
    policy,
  );

  const runtime = runtimeDefault(models);

  const supported =
    levels ??
    providerMetadata(provider, workerInfo?.metadata)?.defaultEffortLevels ??
    reasoningLevels;

  const inheritedLevel = supported.find((level) => level === preferred);

  return {
    provider,
    model: saved.model ?? runtime.model,
    reasoning: allows(saved.reasoning_effort) ?? inheritedLevel,
    providerModel: saved.providerModel,
    providerReasoning: allows(saved.providerReasoning) ?? inheritedLevel,
    runtimeModel: runtime.model,
    workerInfo,
    metadata,
    supported,
    cap,
  };
}

/**
 * Whether the selected model's reasoning support is unknown, as for a typed ID
 * the model list lacks. False when the list itself couldn't load.
 */
export const reasoningUnknown = ({
  workerInfo,
  metadata,
}: ReturnType<typeof modelDefaults>) =>
  !workerInfo?.model_discovery_error &&
  (!metadata ||
    (metadata.supportsEffort !== false &&
      metadata.supportedEffortLevels === undefined));

/** Why a reasoning choice can't be used, or true when it can. */
export function validateReasoning(
  value: string,
  {
    provider,
    reasoning,
    metadata,
    supported,
    cap,
  }: ReturnType<typeof modelDefaults>,
) {
  const resolved = value === "default" ? reasoning : value;

  // Only a choice. Default inherits a saved effort, which Claude Code lowers.
  if (cap && aboveEffortCap(value, cap)) return effortCapReason(cap);

  return (
    !resolved ||
    supported.some((level) => level === resolved) ||
    `Choose a reasoning option supported by ${provider}${metadata ? ` model ${metadata.value}` : ""}: ${supported.length ? supported.join(", ") : "use the worker's default"}.`
  );
}

/** Why a typed model can't be used, or true when it can. */
export function validateModel(
  value: string,
  models: ModelChoice[],
  policy?: ProviderPolicy,
) {
  if (!modelIdFits(value)) return MODEL_ID_TOO_LONG;

  return (
    modelAllowed(policy, models, splitModel(value.trim()).model) ||
    "Managed policy doesn't allow this model."
  );
}
