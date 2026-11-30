import { optionsForProvider } from "../../../core/shared/providers/options.ts";
import {
  withBlockedOptions,
  WORKER_DEFAULTS_HELP,
} from "../../../core/shared/providers/policy.ts";
import type { ProviderDefinition } from "../../../core/shared/providers/registry.ts";
import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import { titleCase } from "../../../core/shared/text.ts";
import {
  childConfigConflict,
  codexSettings,
  conflictingChildPolicy,
  managedChildValue,
  permissionHelp,
  profileChoices,
  profileLabels,
  readOnlyHelp,
  settingRow,
  storedOptions,
} from "./settings.ts";

const profile = settingRow("permission_profile");

export const codexDefinition = {
  id: "codex",
  metadata: {
    displayName: "Codex",
    cliName: "Codex",
    signInCommand: "codex login",
    nativePermissions: {
      permissionOption: "permission_profile",
      permissionSetting: profile.path,
      readOnlyMode: "read-only",
      requiredReadOnlyModeHelp: readOnlyHelp,
      approvalDeciderOption: "approval_decider",
      options: [
        { value: "inherit", label: "Use extension setting" },
        ...profileChoices,
      ],
      formTitle: profile.label,
      help: permissionHelp,
      approvalDecider: true,
      approvalDeciderHelp: "Human-only requests always go to you.",
    },
  },
  settings: {
    schema: codexSettings,
    approvalRows: [{ kind: "select", ...profile, options: profileChoices }],
    restrictionSection: {
      id: "codex-restrictions",
      title: "Codex session restrictions",
      rows: (["project_config", "integrations", "subagents"] as const).map(
        (key) => ({
          kind: "switch",
          ...settingRow(key),
        }),
      ),
    },
    policy: {
      inheritHelp: () => [WORKER_DEFAULTS_HELP],
      settingRow: (row, policy, values) => {
        if (row.kind === "switch" && row.path === "providers.codex.subagents") {
          const lockedValue = managedChildValue(policy.subagents);
          if (lockedValue === undefined) return row;

          if (policy.subagents === "conflict") {
            return {
              ...row,
              lockedValue,
              secondaryLabel: "Policy conflict",
              warning: conflictingChildPolicy,
            };
          }

          return {
            ...row,
            lockedValue,
            secondaryLabel: lockedValue
              ? "Required by policy"
              : "Disabled by policy",
            warning:
              policy.subagents === "required-locally-disabled"
                ? childConfigConflict
                : undefined,
          };
        }

        if (row.kind !== "select" || row.path !== profile.path) return row;
        const selected = settingAt(values, row.path);
        const blocked = policy.blocked.find(({ value }) => value === selected);

        return {
          ...row,
          options: withBlockedOptions(row.options, policy),
          warning:
            blocked &&
            (blocked.fallback === "read-only"
              ? "Managed policy limits this setting to read only."
              : `${blocked.reason} Tasks that inherit this profile fail before the worker runs.`),
        };
      },
      describe: (policy) => ({
        description: "Codex reports these managed requirements.",
        facts: [
          ...(policy.default_model
            ? [{ label: "Default model", detail: policy.default_model.name }]
            : []),
          ...(policy.default_effort
            ? [
                {
                  label: "Default reasoning",
                  detail: titleCase(policy.default_effort),
                },
              ]
            : []),
          ...policy.blocked.map(({ value, reason }) => ({
            label:
              profileChoices.find((choice) => choice.value === value)?.label ??
              value,
            detail: reason,
          })),
          ...policy.notes,
        ],
      }),
    },
  },
  taskFacts(task) {
    const options = storedOptions.safeParse(
      optionsForProvider(task.provider_options, "codex"),
    );

    const facts: Record<string, string> = {};
    if (!options.success) return facts;

    const {
      permission_profile,
      approval_decider,
      project_config,
      integrations,
      subagents,
      effective,
    } = options.data;

    facts["Requested permission profile"] = profileLabels[permission_profile];
    facts["Load project settings"] = project_config ? "On" : "Off";
    facts["Use integrations"] = integrations ? "On" : "Off";
    facts["Subagents requested"] = subagents ? "On" : "Off";

    facts["Approval decision maker"] =
      approval_decider === "user" ? "User" : "Parent agent";

    const usage = options.data.token_usage;

    if (usage && usage.thread_id === task.session_id) {
      facts["Session tokens"] = usage.total.totalTokens.toLocaleString("en-US");
    }

    if (effective) {
      facts["Effective permission profile"] =
        profileLabels[effective.permission_profile];

      facts["Effective subagents"] = effective.subagents ? "On" : "Off";

      if (effective.model) facts["Effective model"] = effective.model;
      if (effective.effort) facts["Effective reasoning"] = effective.effort;
    }

    return facts;
  },
} satisfies ProviderDefinition;
