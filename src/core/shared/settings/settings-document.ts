import { runtimeDefault, WORKER_DEFAULTS_HELP } from "../providers/policy.ts";
import {
  providerDefinitions,
  providerSettingsFor,
} from "../providers/registry.ts";
import { roles } from "../tasks/model.ts";
import { scalarText, titleCase } from "../text.ts";
import { settingSectionSchema } from "./document-contract.generated.ts";
import type {
  HelpPart,
  SettingOption,
  SettingRow,
  SettingSection,
} from "./document-contract.ts";
import { modelScopePath } from "./model-defaults.ts";
import { modelScopes, type ScopeInput } from "./model-scope.ts";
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
export function settingsSections(
  input: ScopeInput,
  scopes = modelScopes(input),
): SettingSection[] {
  const { values, providers } = input;
  const enabledSettings = providerSettingsFor(providers);

  const policies = enabledSettings.flatMap(({ id, settings }) => {
    const policy = input.catalogs.find(
      (catalog) => catalog.provider === id,
    )?.policy;

    return policy ? [{ id, presentation: settings.policy, policy }] : [];
  });

  const applyPolicy = (row: SettingRow) =>
    policies.reduce(
      (current, { presentation, policy }) =>
        presentation.settingRow(current, policy, values),
      row,
    );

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
    // Each provider's own settings, with its managed policy when it reports one.
    ...enabledSettings.map(({ id, metadata, settings }) => {
      const policy = policies.find((entry) => entry.id === id);

      return {
        id,
        title: metadata.displayName,
        group: "Providers",
        help: [
          `${userOnly} Session restrictions apply with every permission choice.`,
        ],
        ...(policy?.policy.managed
          ? {
              policyGroups: [
                {
                  title: "Managed policy",
                  ...policy.presentation.describe(policy.policy),
                },
              ],
            }
          : {}),
        rows: settings.rows.map(applyPolicy),
      };
    }),
    {
      id: "approvals",
      title: "Approvals and projects",
      help: [userOnly],
      rows: (
        [
          {
            kind: "select",
            ...described("approvals.decider"),
            options: options({ user: "User", parent_agent: "Parent agent" }),
          },
          { kind: "switch", ...described("projects.auto_register_chat") },
        ] satisfies SettingRow[]
      ).map(applyPolicy),
    },
    // One section per tier keeps the many model/effort pairs in two tables.
    {
      id: "models",
      title: "Model defaults",
      help: defaultsHelp,
      rows: [
        {
          kind: "models",
          scopes: scopes
            .filter((info) => info.providerScope)
            .map(({ row }) => row),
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
          scopes: scopes
            .filter((info) => !info.providerScope)
            .map(({ row }) => ({
              ...row,
              instructions: {
                ...described(`profiles.${row.id}.instructions`),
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
