import {
  blockedReason,
  withBlockedOptions,
  WORKER_DEFAULTS_HELP,
} from "../../../core/shared/providers/policy.ts";
import type { ProviderPolicy } from "../../../core/shared/providers/types.ts";
import type { SettingRow } from "../../../core/shared/settings/document-contract.ts";
import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import { titleCase } from "../../../core/shared/text.ts";
import { MODE_DISABLED_BY_POLICY, permissionModeName } from "./permissions.ts";

const PROMPTS_DENIED =
  "For Claude, managed policy denies tool calls that would ask for approval. Claude also can't ask questions.";

/**
 * The mode row with modes policy rules out locked, and a warning if it's the
 * saved one. The approval decider row warns when nobody is asked.
 */
export function approvalRow(
  row: SettingRow,
  policy: ProviderPolicy,
  values: unknown,
): SettingRow {
  if (row.kind !== "select") return row;

  if (row.path === "approvals.decider") {
    return policy.prompts_denied ? { ...row, warning: PROMPTS_DENIED } : row;
  }

  if (row.path !== "providers.claude.permission_mode") return row;

  const saved = String(settingAt(values, row.path));
  const reason = blockedReason(policy, saved);

  return {
    ...row,
    options: withBlockedOptions(row.options, policy),
    ...(reason
      ? {
          warning:
            reason === MODE_DISABLED_BY_POLICY
              ? "Managed policy disables this mode. New tasks ask for approval."
              : "This mode isn't available. New tasks ask for approval.",
        }
      : {}),
  };
}

const defaultLabel = (managed: boolean) =>
  managed ? "the managed default" : "Claude Code's default";

/**
 * The runtime defaults inherited after provider and profile settings, naming
 * whether managed policy or Claude Code sets each.
 */
export function inheritHelp(
  policy: ProviderPolicy | undefined,
  runtime: { model?: string; effort?: string; modelReasons?: boolean },
): string[] {
  const managedModel = policy?.default_model?.name;
  const managedEffort = policy?.default_effort;
  const model = managedModel ?? runtime.model;
  const effort = managedEffort ?? runtime.effort;

  if (!model && !effort) {
    return [WORKER_DEFAULTS_HELP];
  }

  // A default model without reasoning levels doesn't run the reasoning.
  const together =
    runtime.modelReasons !== false && !managedModel === !managedEffort;

  if (model && effort && together) {
    return [
      `${defaultLabel(!!managedModel)}, ${model} with ${titleCase(effort)} reasoning.`,
    ];
  }

  const modelPart = model
    ? `${defaultLabel(!!managedModel)} model, ${model}`
    : "the worker's own model";

  const effortPart = effort
    ? `${defaultLabel(!!managedEffort)} reasoning, ${titleCase(effort)}`
    : "the worker's own reasoning";

  return [`${modelPart}, and ${effortPart}.`];
}

const SOURCE_HELP = {
  console: "Your organization's admin console sets these limits.",
  device: "A policy on this computer sets these limits.",
};

/** What the panel shows about managed policy. */
function policyFacts(policy: ProviderPolicy) {
  const modes = policy.blocked
    .filter(({ reason }) => reason === MODE_DISABLED_BY_POLICY)
    .map(({ value }) => permissionModeName(value));

  const reasoning = defaultReasoning(policy);
  const limit = reasoningLimit(policy);

  return [
    ...(policy.default_model
      ? [{ label: "Default model", detail: `${policy.default_model.name}.` }]
      : []),
    ...(reasoning ? [{ label: "Default reasoning", detail: reasoning }] : []),
    ...(modes.length
      ? [
          {
            label: "Permission modes",
            detail: `Turned off: ${modes.join(", ")}.`,
          },
        ]
      : []),
    ...(policy.available_models
      ? [
          {
            label: "Models",
            detail: policy.available_models.length
              ? `Limited to ${policy.available_models.join(", ")}.`
              : "Limited to the default model.",
          },
        ]
      : []),
    ...(limit ? [{ label: "Reasoning", detail: limit }] : []),
    ...(policy.prompts_denied
      ? [
          {
            label: "Approvals",
            detail:
              "Tool calls that would ask for approval are denied, and Claude can't ask questions.",
          },
        ]
      : []),
    ...policy.notes,
  ];
}

/** The managed default reasoning in words, such as "Medium, and Low for sonnet." */
function defaultReasoning({
  default_effort,
  model_default_effort,
}: ProviderPolicy) {
  const parts = [
    ...(default_effort ? [titleCase(default_effort)] : []),
    ...Object.entries(model_default_effort ?? {}).map(
      ([model, level]) => `${titleCase(level)} for ${model}`,
    ),
  ];

  return parts.length
    ? `${parts[0]}${parts.length > 1 ? `, and ${parts.slice(1).join(", ")}` : ""}.`
    : undefined;
}

/** The managed reasoning caps in words, such as "Limited to High, and Low for opus." */
function reasoningLimit({ max_effort, model_max_effort }: ProviderPolicy) {
  const all = max_effort && max_effort !== "max" ? titleCase(max_effort) : "";

  // A model's `max` only lifts a top-level cap.
  const own = Object.entries(model_max_effort ?? {})
    .filter(([, level]) => all || level !== "max")
    .map(([model, level]) =>
      level === "max"
        ? `no limit for ${model}`
        : `${titleCase(level)} for ${model}`,
    );

  if (!all) return own.length ? `Limited to ${own.join(", ")}.` : undefined;

  return own.length
    ? `Limited to ${all}, and ${own.join(", ")}.`
    : `Limited to ${all}.`;
}

export function describePolicy(policy: ProviderPolicy) {
  return {
    description: policy.source
      ? SOURCE_HELP[policy.source]
      : "Claude Code reports managed policy.",
    facts: policyFacts(policy),
  };
}
