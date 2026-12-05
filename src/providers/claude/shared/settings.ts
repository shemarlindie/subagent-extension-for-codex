import { z } from "zod";

import type {
  SettingRow,
  SettingSection,
} from "../../../core/shared/settings/document-contract.ts";
import {
  settingSwitch,
  settingText,
} from "../../../core/shared/settings/setting-text.ts";
import {
  claudeOverrideDefaults,
  claudePermissionModes,
  claudePermissionModeSchema,
  permissionLabel,
} from "./permissions.ts";

/** Claude's settings block, saved under `providers.claude`. */
export const claudeSettingsSchema = z
  .strictObject({
    permission_mode: claudePermissionModeSchema
      .meta({
        title: "Claude permission mode",
        description:
          "Tasks use this mode unless you choose another. Your other Claude Code settings still apply while Load settings files is on.",
      })
      .default("auto"),
    // Restriction titles drop "Claude": their settings group already names it.
    sandbox: settingSwitch(
      claudeOverrideDefaults.sandbox,
      "Bash sandbox",
      "Turn on Claude Code's Bash sandbox for delegated tasks. When off, your Claude Code sandbox settings apply.",
    ),
    subagents: settingSwitch(
      claudeOverrideDefaults.subagents,
      "Allow subagents",
      "Delegated sessions may start subagents with the Agent tool.",
    ),
    settings_files: settingSwitch(
      claudeOverrideDefaults.settings_files,
      "Load settings files",
      "Sessions load your user, project and local Claude Code settings, including instructions, skills, hooks, permission rules, sandbox settings and MCP servers. Off ignores all of them, including your deny rules and sandbox.",
    ),
    user_mcp: settingSwitch(
      claudeOverrideDefaults.user_mcp,
      "Use MCP servers",
      "Sessions may use MCP servers from your Claude Code configuration, such as project, user and plugin servers. This also requires Load settings files. Off leaves only the extension's own server.",
    ),
  })
  .prefault({});

const field = claudeSettingsSchema.unwrap().shape;

const row = (key: keyof typeof field) => ({
  path: `providers.claude.${key}`,
  ...settingText(field[key]),
});

export const claudeApprovalRows: SettingRow[] = [
  {
    kind: "select",
    ...row("permission_mode"),
    options: claudePermissionModes.map((mode) => ({
      value: mode,
      label: permissionLabel(mode),
    })),
  },
];

export const claudeRestrictionsSection: SettingSection = {
  id: "restrictions",
  title: "Claude session restrictions",
  help: [
    "Limits on delegated Claude sessions, in every permission mode. Only you can change these settings.",
  ],
  rows: [
    { kind: "switch", ...row("sandbox") },
    { kind: "switch", ...row("subagents") },
    { kind: "switch", ...row("settings_files") },
    { kind: "switch", ...row("user_mcp") },
  ],
};
