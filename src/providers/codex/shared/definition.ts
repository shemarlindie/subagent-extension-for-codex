import { optionsForProvider } from "../../../core/shared/providers/options.ts";
import {
  withBlockedOptions,
  WORKER_DEFAULTS_HELP,
} from "../../../core/shared/providers/policy.ts";
import type { ProviderDefinition } from "../../../core/shared/providers/registry.ts";
import {
  codexSettings,
  profileChoices,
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
      approvalDeciderOption: "approval_decider",
      options: [
        { value: "inherit", label: "Use extension setting" },
        ...profileChoices,
      ],
      formTitle: profile.label,
      help: "Choose the files the task can change.",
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
      apply: (sections, policy) =>
        !policy
          ? sections
          : sections.map((section) => ({
              ...section,
              ...(section.id === "codex-restrictions"
                ? { facts: policy.notes }
                : {}),
              rows: section.rows.map((row) =>
                row.kind === "select" && row.path === profile.path
                  ? { ...row, options: withBlockedOptions(row.options, policy) }
                  : row,
              ),
            })),
    },
  },
  taskFacts(task) {
    const options = storedOptions.safeParse(
      optionsForProvider(task.provider_options, "codex"),
    );

    const facts: Record<string, string> = {};
    if (!options.success) return facts;

    const { permission_profile, approval_decider, subagents, effective } =
      options.data;

    facts["Requested permission profile"] = permission_profile;
    facts["Native child agents requested"] = subagents ? "On" : "Off";

    facts["Approval decision maker"] =
      approval_decider === "user" ? "User" : "Parent agent";

    if (effective) {
      facts["Effective permission profile"] = effective.permission_profile;

      facts["Effective native child agents"] = effective.subagents
        ? "On"
        : "Off";

      if (subagents && !effective.subagents) {
        facts["Effective native child agents"] =
          "Off until child input routing is available";
      }

      if (effective.approvals) {
        facts["Effective approvals"] = effective.approvals;
      }

      if (effective.model) facts["Effective model"] = effective.model;
      if (effective.effort) facts["Effective reasoning"] = effective.effort;
    }

    return facts;
  },
} satisfies ProviderDefinition;
