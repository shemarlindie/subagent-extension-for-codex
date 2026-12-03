import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { splitModel } from "../../../core/shared/providers/model-provider.ts";
import {
  aboveEffortCap,
  effortCap,
  effortCapReason,
  managedEffort,
  runtimeDefault,
} from "../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../core/shared/providers/types.ts";
import { resolveModelDefaults } from "../../../core/shared/settings/model-defaults.ts";
import { reasoningLevels } from "../../../core/shared/tasks/reasoning.ts";
import type { Defaults, Worker } from "../../app/state/types.ts";
import { workerChoice } from "./delegation.ts";

/** A saved level a start keeps. It skips one the model is known not to support. */
function runnableLevel(metadata: ModelChoice | undefined, level?: string) {
  const known =
    metadata?.supportsEffort === false ? [] : metadata?.supportedEffortLevels;

  return level && (!known || known.some((item) => item === level))
    ? level
    : undefined;
}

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
  worker: string,
  selectedModel: string,
) {
  const { provider, profile } = workerChoice(worker);
  const workerInfo = workers.find((item) => item.provider === provider);
  const policy = workerInfo?.policy;
  const saved = resolveModelDefaults(defaults, { provider, profile }, workers);

  // Blank uses Default, including a model set by managed policy. The worker
  // already follows a tagged model's provider.
  const runs =
    splitModel(selectedModel.trim()).model || saved.model || "default";

  const models = workerInfo?.models ?? [];
  const metadata = models.find((item) => item.value === runs);
  const runtime = runtimeDefault(models);

  const supported =
    metadata?.supportsEffort === false
      ? []
      : (metadata?.supportedEffortLevels ??
        providerMetadata(provider, workerInfo?.metadata)?.defaultEffortLevels ??
        reasoningLevels);

  const model = metadata?.resolvedModel ?? runs;

  // The model's own default includes the managed default, which covers an unlisted model.
  const inheritedLevel = supported.find(
    (level) =>
      level === (metadata?.resolvedEffort ?? managedEffort(policy, model)),
  );

  return {
    provider,
    model: saved.model ?? runtime.model,
    reasoning:
      runnableLevel(metadata, saved.reasoning_effort) ?? inheritedLevel,
    providerModel: saved.providerModel,
    providerReasoning:
      runnableLevel(metadata, saved.providerReasoning) ?? inheritedLevel,
    runtimeModel: runtime.model,
    workerInfo,
    metadata,
    supported,
    cap: effortCap(policy, model),
  };
}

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
