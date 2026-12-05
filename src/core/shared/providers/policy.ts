import { reasoningLevels } from "../tasks/reasoning.ts";
import { titleCase } from "../text.ts";
import type { ModelChoice, ProviderPolicy } from "./types.ts";

export const FAMILY_ALIASES = ["opus", "sonnet", "haiku", "fable"];

/** Whether a model choice names no fixed model, so any model can honor it. */
export const flexibleModel = (value: string | undefined) => {
  const name = value?.replace(/\[.*\]$/, "");

  return !name || ["default", "best", "opusplan"].includes(name);
};

/** Under a model menu when the managed allowlist shortens it. */
export const MODELS_LIMITED = "Managed policy limits these models.";

/** Inherit help when nothing sets a default model or reasoning. */
export const WORKER_DEFAULTS_HELP =
  "the worker's own default. This applies to model and reasoning.";

/** Whether an ID is a dated or fast form of another. */
export const isModelVariant = (model: string, base: string) =>
  model.startsWith(base) && /^(-\d{8}|-fast)+$/.test(model.slice(base.length));

function entryAllows(entry: string, model: string, exact: boolean) {
  if (model === entry) return true;
  if (FAMILY_ALIASES.includes(entry)) return model.includes(`-${entry}-`);
  if (!model.startsWith(entry)) return false;

  // An exact entry still covers its dated and fast IDs.
  return !exact || isModelVariant(model, entry);
}

/**
 * Whether a typed model fits an allowlist. Claude Code lets an excluded model
 * run when a task names it, so the extension has to check. Its matching is
 * simpler than the CLI's, so an older ID of an allowed family may be refused,
 * and an alias still works.
 */
export function modelAllowed(
  policy: ProviderPolicy | undefined,
  models: readonly ModelChoice[],
  value: string,
) {
  const entries = policy?.available_models;
  const exact = policy?.available_models_match === "exact";
  const model = value.replace(/\[.*\]$/, "");

  if (!entries || !model || model === "default") return true;

  return (
    models.some(
      (choice) =>
        choice.value === value ||
        choice.value === model ||
        choice.resolvedModel === model,
    ) || entries.some((entry) => entryAllows(entry, model, exact))
  );
}

/**
 * A model's display name, by its value or the full ID an alias stands for,
 * falling back to the ID for undiscovered models.
 */
export function modelName(models: readonly ModelChoice[], value: string) {
  return catalogEntry(models, value)?.displayName ?? value;
}

/** Prefer a catalog ID to an alias that resolves to the same model. */
export function catalogEntry(models: readonly ModelChoice[], value: string) {
  return (
    models.find((model) => model.value === value) ??
    models.find(
      (model) => model.value !== "default" && model.resolvedModel === value,
    )
  );
}

/**
 * The model, by name, the catalog's Default entry runs, and that model's
 * default reasoning: the provider's own defaults, or managed defaults.
 * `modelReasons` is false when the default model has no reasoning levels.
 */
export function runtimeDefault(models: readonly ModelChoice[]) {
  const entry = models.find(({ value }) => value === "default");

  return {
    model: entry?.resolvedModel && modelName(models, entry.resolvedModel),
    effort: entry?.resolvedEffort,
    modelReasons: entry?.supportsEffort !== false,
  };
}

/** The model ID a choice runs, from the catalog. Blank runs Default. */
export const resolvedModel = (models: readonly ModelChoice[], value = "") =>
  models.find((choice) => choice.value === (value || "default"))
    ?.resolvedModel ?? value;

/** A model ID's entry in a by-model map, in any of its spellings. */
const modelEntry = (levels: Record<string, string> = {}, model: string) => {
  const id = model.replace(/\[.*\]$/, "");

  return Object.entries(levels).find(([key]) =>
    entryAllows(key, id, true),
  )?.[1];
};

/**
 * The highest reasoning policy allows for a model ID, if it limits it. A
 * model's own cap replaces the top-level one, and `max` means no limit.
 */
export function effortCap(policy: ProviderPolicy | undefined, model: string) {
  const cap = modelEntry(policy?.model_max_effort, model) ?? policy?.max_effort;

  return cap === "max" ? undefined : cap;
}

/**
 * The reasoning a model ID runs when nothing else sets it, if managed policy sets it.
 * A model's own default replaces the top-level one.
 */
const managedEffort = (policy: ProviderPolicy | undefined, model: string) =>
  modelEntry(policy?.model_default_effort, model) ?? policy?.default_effort;

const rank = (level: string) =>
  reasoningLevels.indexOf(level as (typeof reasoningLevels)[number]);

/** Whether a level is above a cap. Default inherits, so it never is. */
export const aboveEffortCap = (level: string, cap: string | undefined) =>
  !!cap && rank(level) > rank(cap);

export const effortCapReason = (cap: string) =>
  `Managed policy limits reasoning to ${titleCase(cap)}.`;

/** Reasoning choices, with those above the cap locked and explained. */
export function withEffortCap<O extends { value: string }>(
  options: O[],
  cap: string | undefined,
) {
  return options.map((option) =>
    cap && aboveEffortCap(option.value, cap)
      ? { ...option, disabled: true, description: effortCapReason(cap) }
      : option,
  );
}

/** Reasoning choices and defaults for the model that will actually run. */
export function modelReasoning(
  models: ModelChoice[],
  value: string,
  policy?: ProviderPolicy,
) {
  const metadata = models.find((choice) => choice.value === value);
  const id = metadata?.resolvedModel ?? value;

  const levels: readonly string[] | undefined =
    metadata?.supportsEffort === false ? [] : metadata?.supportedEffortLevels;

  const allows = (level?: string) =>
    level && (!levels || levels.includes(level)) ? level : undefined;

  return {
    metadata,
    levels,
    allows,
    preferred: allows(metadata?.resolvedEffort ?? managedEffort(policy, id)),
    cap: effortCap(policy, id),
  };
}

/** Why policy rules out a permission mode, if it does. */
export const blockedReason = (
  policy: ProviderPolicy | undefined,
  mode: string,
) => policy?.blocked.find((item) => item.value === mode)?.reason;

/** Permission mode choices, with those policy rules out locked and explained. */
export function withBlockedOptions<O extends { value: string }>(
  options: O[],
  policy: ProviderPolicy | undefined,
) {
  return options.map((option) => {
    const reason = blockedReason(policy, option.value);

    return reason ? { ...option, disabled: true, description: reason } : option;
  });
}

/** Keep a blocked choice when the worker has no fallback so start reports the reason. */
export const allowedPermissionMode = (
  policy: ProviderPolicy | undefined,
  mode: string,
) => policy?.blocked.find((entry) => entry.value === mode)?.fallback ?? mode;

/** Visible facts about managed policy, in the order the provider describes them. */
export function policyFacts(
  details: Record<string, string | false | undefined | null>,
) {
  return Object.entries(details).flatMap(([label, detail]) =>
    detail ? [{ label, detail }] : [],
  );
}
