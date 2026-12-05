import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import { optionsForProvider } from "../../../../shared/providers/options.ts";
import {
  aboveEffortCap,
  blockedReason,
  effortCap,
  effortCapReason,
  modelAllowed,
  resolvedModel,
} from "../../../../shared/providers/policy.ts";
import type { ProviderPolicy } from "../../../../shared/providers/types.ts";
import type { SettingsValues } from "../../../../shared/settings/settings-schema.ts";
import type { Start, Task } from "../../../../shared/tasks/model.ts";
import { labelFromKey, withFinalPeriod } from "../../../../shared/text.ts";
import { PolicyRejectedError } from "../../../platform/logging/error-metadata.ts";
import { logEvent } from "../../../platform/logging/logger.ts";
import type { Provider } from "../../providers/types.ts";
import { modelRejectingEffort } from "./model-effort.ts";

const MODEL_NOT_ALLOWED = "Managed policy doesn't allow this model.";

const modelLimit = (model: string): EventPayloadMap["agent.limited"] => ({
  setting: "model",
  requested: model,
  effective: "default",
  reason: `Running with the default model. Managed policy doesn't allow ${model}.`,
});

/** Whether a start request names an effort itself. `default` inherits the saved one. */
export function effortRequested(input: unknown) {
  const { reasoning_effort: effort } = input as { reasoning_effort?: unknown };

  return !!effort && effort !== "default";
}

/** The mode a request names itself, as opposed to the saved default it inherits. */
function explicitMode(provider: Provider, input: Start) {
  const option = provider.metadata?.nativePermissions?.permissionOption;
  if (!option) return undefined;

  const mode = optionsForProvider(input.provider_options, provider.id)[option];

  return typeof mode === "string" && mode !== "inherit"
    ? { option, value: mode }
    : undefined;
}

/** Which choices a start request makes itself, as opposed to saved defaults. */
export type Requested = { model: boolean; effort: boolean };

/** Catalog aliases are needed only for an allowlist or a model-specific effort cap. */
async function modelsForPolicy(
  provider: Provider,
  defaults: SettingsValues,
  repository: string,
  policy: ProviderPolicy | undefined,
  { model }: Start,
  requested: Requested,
) {
  const needsModels =
    (model && policy?.available_models) ||
    (requested.effort && policy?.model_max_effort);

  return needsModels
    ? ((await provider.models?.(defaults, repository).catch(() => [])) ?? [])
    : [];
}

/**
 * Fits a start request to managed policy. A choice the request makes itself fails
 * with the reason, so whoever asked can act on it. A saved model no longer
 * allowed gives way to the default with a note, since nobody asked for it just
 * now. A saved mode needs nothing here:
 * Claude Code falls back itself, and the provider reports it. Without discovery
 * there's nothing to check against, and tasks are still checked as they run.
 * Policy is read in the task's project folder, whose settings apply to it.
 */
export async function checkStartPolicy(
  provider: Provider,
  input: Start,
  defaults: SettingsValues,
  requested: Requested,
  repository: string,
): Promise<
  Pick<Start, "model" | "reasoning_effort"> & {
    limited?: EventPayloadMap["agent.limited"];
  }
> {
  const mode = explicitMode(provider, input);
  const { model, reasoning_effort } = input;

  if (
    !provider.policy ||
    (!mode && !model && (!reasoning_effort || reasoning_effort === "default"))
  ) {
    return { model, reasoning_effort };
  }

  const policy = await provider
    .policy(defaults, repository)
    .catch(() => undefined);

  const reason = mode && blockedReason(policy, mode.value);

  const reject = (setting: string, value: string, why: string, text = why) => {
    logEvent("warn", "provider.policy_rejected", {
      provider: provider.id,
      setting,
      value,
      reason: why,
    });

    return new PolicyRejectedError(text);
  };

  if (reason) {
    throw reject(
      mode.option,
      mode.value,
      reason,
      `Can't use ${labelFromKey(mode.option)} ${mode.value}: ${withFinalPeriod(reason)}`,
    );
  }

  const models = await modelsForPolicy(
    provider,
    defaults,
    repository,
    policy,
    input,
    requested,
  );

  const excluded = !!model && !modelAllowed(policy, models, model);

  if (excluded && requested.model) {
    throw reject("model", model, MODEL_NOT_ALLOWED);
  }

  const fitted = excluded
    ? { model: undefined, reasoning_effort, limited: modelLimit(model) }
    : { model, reasoning_effort };

  // A saved effort above the cap starts, and Claude Code lowers it.
  const effort = fitted.reasoning_effort ?? "";
  const cap = effortCap(policy, resolvedModel(models, fitted.model));

  if (requested.effort && cap && aboveEffortCap(effort, cap)) {
    throw reject("reasoning_effort", effort, effortCapReason(cap));
  }

  return fitted;
}

/**
 * Moves a task to the default model when policy has excluded its model since it
 * started, because Claude Code can run an excluded model it's asked for. Returns
 * the note to show. The session's history carries over.
 */
export async function limitTurnModel(
  provider: Provider,
  t: Task,
  defaults: SettingsValues,
) {
  if (!t.model || !provider.policy) return undefined;

  const { repository } = t;

  const policy = await provider
    .policy(defaults, repository)
    .catch(() => undefined);

  if (!policy?.available_models) return undefined;

  const models =
    (await provider.models?.(defaults, repository).catch(() => [])) ?? [];

  if (modelAllowed(policy, models, t.model)) return undefined;

  const limited = modelLimit(t.model);
  delete t.model;

  if (await modelRejectingEffort(provider, t, defaults, repository)) {
    delete t.reasoning_effort;
  }

  return limited;
}
