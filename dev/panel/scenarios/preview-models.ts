import { modelAllowed } from "../../../src/core/shared/providers/policy.ts";
import type {
  ModelChoice,
  ProviderPolicy,
} from "../../../src/core/shared/providers/types.ts";

const previewModels: [ModelChoice, ...ModelChoice[]] = [
  {
    value: "default",
    resolvedModel: "claude-opus-5-5",
    displayName: "Default (recommended)",
    description: "Opus 5.5 · Best for everyday, complex tasks",
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    resolvedEffort: "high",
  },
  {
    value: "opus",
    resolvedModel: "claude-opus-5-5",
    displayName: "Opus 5.5",
    description: "For complex work and everyday tasks",
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    resolvedEffort: "high",
  },
  {
    value: "sonnet",
    resolvedModel: "claude-sonnet-5-5",
    displayName: "Sonnet 5.5",
    description: "Most efficient for simpler tasks",
    supportedEffortLevels: ["low", "medium", "high"],
    resolvedEffort: "medium",
  },
  {
    value: "haiku",
    resolvedModel: "claude-haiku-4-5",
    displayName: "Haiku 4.5",
    description: "Fastest for quick answers",
    supportsEffort: false,
  },
];

/**
 * Policy as discovery reports it, with a lock the extension can't apply. The
 * dev host offers it as an example to edit.
 */
export const previewManagedPolicy: ProviderPolicy = {
  managed: true,
  source: "console",
  blocked: [
    {
      value: "auto",
      fallback: "default",
      reason: "Disabled by managed policy",
    },
    {
      value: "bypassPermissions",
      fallback: "default",
      reason: "Disabled by managed policy",
    },
  ],
  available_models: ["sonnet", "haiku"],
  available_models_match: "prefix",
  default_model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
  default_effort: "low",
  max_effort: "medium",
  prompts_denied: true,
  notes: [{ label: "Hooks", detail: "Only managed hooks run." }],
};

/**
 * Applies the top-level reasoning setting to every model that supports it.
 */
const runningEffort = (models: ModelChoice[], effort?: string) =>
  effort
    ? models.map((model) =>
        model.supportsEffort === false
          ? model
          : { ...model, resolvedEffort: effort },
      )
    : models;

/** Default as discovery reports it, naming the managed default model. */
function managedDefault({ default_model }: ProviderPolicy): ModelChoice {
  const plain = previewModels[0];

  if (!default_model) return plain;

  const runs = previewModels.find(
    ({ resolvedModel }) => resolvedModel === default_model.id,
  );

  return {
    ...plain,
    resolvedModel: default_model.id,
    description: `Use the default model (currently ${default_model.name}) · Set by managed policy`,
    supportedEffortLevels: runs?.supportedEffortLevels,
    supportsEffort: runs?.supportsEffort,
  };
}

/** The docs site's own Claude Code settings choose Sonnet, and Low reasoning for every model. */
const projectDefaults: Record<string, Partial<ModelChoice>> = {
  "/demo/docs": {
    resolvedModel: "claude-sonnet-5-5",
    resolvedEffort: "low",
    supportedEffortLevels: ["low", "medium", "high"],
  },
};

/**
 * What discovery reports for a worker in `repository`, with the policy's
 * allowlist applied.
 */
export const previewCatalog = (
  policy?: ProviderPolicy,
  repository?: unknown,
) =>
  policy
    ? {
        models: runningEffort(
          [
            managedDefault(policy),
            ...previewModels.filter(
              ({ value, resolvedModel = value }) =>
                value !== "default" &&
                (modelAllowed(policy, [], value) ||
                  modelAllowed(policy, [], resolvedModel)),
            ),
          ],
          policy.default_effort,
        ),
        policy,
      }
    : {
        models: runningEffort(
          previewModels.map((model) =>
            model.value === "default"
              ? { ...model, ...projectDefaults[String(repository)] }
              : model,
          ),
          projectDefaults[String(repository)]?.resolvedEffort,
        ),
      };
