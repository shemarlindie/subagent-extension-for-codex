import {
  MODELS_LIMITED,
  runtimeDefault,
  WORKER_DEFAULTS_HELP,
} from "../providers/policy.ts";
import {
  providerDefinitions,
  providerSettingsFor,
} from "../providers/registry.ts";
import { roles } from "../tasks/model.ts";
import { scalarText, titleCase } from "../text.ts";
import { settingSectionSchema } from "./document-contract.generated.ts";
import type {
  HelpPart,
  ModelScope,
  SettingOption,
  SettingRow,
  SettingSection,
} from "./document-contract.ts";
import { modelScopePath } from "./model-defaults.ts";
import { modelScope, type ScopeInput } from "./model-scope.ts";
import { settingAt } from "./setting-path.ts";
import { settingText } from "./setting-text.ts";
import {
  branchPrefixPattern,
  profileInstructionsMaxLength,
  settingSchemaAt,
} from "./settings-schema.ts";

export const sectionSchema = settingSectionSchema;

export type {
  HelpPart,
  ModelScope,
  ProseSetting,
  SettingRow,
  SettingSection,
} from "./document-contract.ts";

// Agents read this in an effort field's description, and the panel shows it
// beside a scope flagged `unsupported`.
export const unsupportedEffortWarning =
  "This model doesn't support this level. New tasks use the default.";

/** Help parts, with a link to a setting the panel doesn't show as plain text. */
export const withHelp = (parts: HelpPart[], shown: unknown) =>
  parts.map((part) =>
    typeof part === "string" || settingAt(shown, part.setting) !== undefined
      ? part
      : part.text,
  );

/** A row's path with the label and help its schema defines. */
function described(path: string) {
  const schema = settingSchemaAt(path);
  if (!schema) throw new Error(`Unknown setting ${path}`);

  return { path, ...settingText(schema) };
}

const options = (labels: Record<string, string>): SettingOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The dialog's sections, in display order. */
export function settingsSections(input: ScopeInput): SettingSection[] {
  const { values, providers } = input;
  const enabledSettings = providerSettingsFor(providers);

  const policies = enabledSettings.flatMap(({ id, metadata, settings }) => {
    const policy = input.catalogs.find(
      (catalog) => catalog.provider === id,
    )?.policy;

    return policy
      ? [{ title: metadata.displayName, presentation: settings.policy, policy }]
      : [];
  });

  const applyPolicy = (row: SettingRow) =>
    policies.reduce(
      (current, { presentation, policy }) =>
        presentation.settingRow(current, policy, values),
      row,
    );

  const policyGroups = policies.flatMap(({ title, presentation, policy }) =>
    policy.managed ? [{ title, ...presentation.describe(policy) }] : [],
  );

  const scopeRow = (scope: string, label: string): ModelScope => {
    const info = modelScope(scope, input);

    // A provider's menu lists its own catalog. Profile menus list every
    // provider's models, so any allowlist shortens them.
    const modelsLimited = input.catalogs.some(
      ({ provider, policy }) =>
        policy?.available_models && (!info.providerScope || provider === scope),
    );

    return {
      id: scope,
      label,
      model: {
        path: info.modelPath,
        label: `${label} model`,
        options: info.modelChoices,
        ...(modelsLimited ? { footer: MODELS_LIMITED } : {}),
        ...(info.modelExcluded
          ? {
              warning:
                "Managed policy doesn't allow this model. New tasks use the default.",
            }
          : {}),
      },
      effort: {
        path: info.effortPath,
        label: `${label} reasoning`,
        options: info.effortChoices,
        unsupported: info.unsupported,
        ...(info.effortLowered
          ? {
              warning: `Managed policy doesn't allow this level. New tasks use ${titleCase(info.effortLowered)}.`,
            }
          : {}),
      },
    };
  };

  // Each model section explains inheritance from its own rows' side and links
  // to the other section's exact setting; the defaults stand in for "the
  // task's" profile and provider.
  const modelPath = (scope: unknown) =>
    `${modelScopePath(scalarText(scope))}.model`;

  const taskProvider = scalarText(settingAt(values, "task.provider"));
  const profileModel = modelPath(settingAt(values, "task.worker_profile"));
  const providerModel = modelPath(taskProvider);

  // New tasks inherit the saved provider's defaults.
  const taskCatalog = input.catalogs.find(
    ({ provider }) => provider === taskProvider,
  );

  const inherit = providerDefinitions()
    .find(({ id }) => id === taskProvider)
    ?.settings?.policy.inheritHelp(
      taskCatalog?.policy,
      runtimeDefault(taskCatalog?.models ?? []),
    ) ?? [WORKER_DEFAULTS_HELP];

  const defaultsHelp = withHelp(
    [
      "The task's ",
      { text: "worker profile", setting: profileModel },
      " defaults override these. Inherit uses ",
      ...inherit,
      " Task choices override all defaults.",
    ],
    values,
  );

  const profilesHelp = withHelp(
    [
      "A profile's tasks run on the provider its model belongs to. Inherit runs on the default provider and uses its ",
      { text: "provider", setting: providerModel },
      " default, then ",
      ...inherit,
      " Task choices override profile defaults.",
    ],
    values,
  );

  const userOnly = "Only you can change these settings.";

  return [
    {
      id: "task",
      title: "Task defaults",
      rows: [
        {
          kind: "select",
          ...described("task.provider"),
          options: providers.map((value) => ({
            value,
            label: titleCase(value),
          })),
        },
        {
          kind: "select",
          ...described("task.worker_profile"),
          options: roles.map((value) => ({ value, label: titleCase(value) })),
        },
        {
          kind: "select",
          ...described("task.workspace_strategy"),
          options: options({
            current_repo: "Project folder",
            worktree: "Isolated worktree",
          }),
        },
        {
          kind: "text",
          ...described("task.worktree_branch_prefix"),
          maxLength: 100,
          pattern: branchPrefixPattern,
        },
        {
          kind: "budget",
          ...described("task.budget.max_cost_usd"),
          unit: "USD",
          min: 0.01,
        },
        {
          kind: "budget",
          ...described("task.budget.max_runtime_minutes"),
          unit: "mins",
          min: 0.01,
        },
      ],
    },
    {
      id: "approvals",
      title: "Approvals and projects",
      help: [userOnly],
      rows: (
        [
          ...enabledSettings.flatMap(({ settings }) => settings.approvalRows),
          {
            kind: "select",
            ...described("approvals.decider"),
            options: options({ user: "User", parent_agent: "Parent agent" }),
          },
          { kind: "switch", ...described("projects.auto_register_chat") },
        ] satisfies SettingRow[]
      ).map(applyPolicy),
    },
    ...enabledSettings.map(({ settings: { restrictionSection } }) => ({
      ...restrictionSection,
      rows: restrictionSection.rows.map(applyPolicy),
    })),
    ...(policyGroups.length
      ? [
          {
            id: "managed-policy",
            title: "Managed policy",
            policyGroups,
            rows: [],
          },
        ]
      : []),
    // One section per tier keeps the many model/effort pairs in two tables.
    {
      id: "models",
      title: "Model defaults",
      help: defaultsHelp,
      rows: [
        {
          kind: "models",
          scopes: [
            ...(input.modelProviders ?? providers).map((provider) =>
              scopeRow(provider, titleCase(provider)),
            ),
          ],
        },
      ],
    },
    {
      id: "profile-models",
      title: "Worker profiles",
      help: profilesHelp,
      rows: [
        {
          kind: "models",
          scopes: roles.map((role) => ({
            ...scopeRow(role, titleCase(role)),
            instructions: {
              ...described(`profiles.${role}.instructions`),
              maxLength: profileInstructionsMaxLength,
            },
          })),
        },
      ],
    },
    {
      id: "appearance",
      title: "Appearance",
      rows: [
        { kind: "switch", ...described("panel.row_icons") },
        { kind: "switch", ...described("panel.plan_usage_meter") },
      ],
    },
  ];
}
