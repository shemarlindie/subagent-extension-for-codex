import { z } from "zod";

import { contextUsageSchema } from "../../../core/shared/providers/session-reports.ts";
import type { ProviderPolicy } from "../../../core/shared/providers/types.ts";
import { settingText } from "../../../core/shared/settings/setting-text.ts";
import { approvalDeciderSchema } from "../../../core/shared/tasks/model.ts";
import { sessionTokens } from "./usage.ts";

// Ordered from least to most authority for agent-supplied overrides.
export const permissionProfiles = [
  "read-only",
  "ask",
  "auto",
  "full-access",
] as const;

export type PermissionProfile = (typeof permissionProfiles)[number];

export const profileLabels = {
  ask: "Ask for approval",
  auto: "Approve for me",
  "full-access": "Full access",
  "read-only": "Read only",
} satisfies Record<PermissionProfile, string>;

export const profileChoices = Object.entries(profileLabels).map(
  ([value, label]) => ({ value, label }),
);

export const conflictingChildPolicy =
  "Managed policy both requires and disables child agents. An administrator must resolve this before Codex tasks can start.";

export function childSettingWarning(
  policy: ProviderPolicy["subagents"],
  enabled: boolean,
) {
  if (policy === "conflict") return conflictingChildPolicy;

  if (policy === "required-locally-disabled") {
    const warning =
      "Managed policy requires child agents. Your Codex default disables them. Set agents.enabled = true for the task workspace.";

    return enabled ? warning : warning + " Turn on Allow subagents.";
  }

  if (policy === "required" && !enabled) {
    return "Managed policy requires child agents. Turn on Allow subagents before starting a Codex task.";
  }

  if (policy === "disabled" && enabled) {
    return "Managed policy disables child agents for Codex tasks.";
  }

  return undefined;
}

export const readOnlyHelp =
  "Read only lets commands and file tools inspect the workspace and attachments without editing files. An authorized MCP tool can make changes through its server.";

export const permissionHelp =
  "Ask for approval sends eligible requests to the selected decision maker. Approve for me uses Codex’s automatic reviewer. Full access runs commands without a sandbox and skips approval prompts for commands and MCP tools. " +
  readOnlyHelp +
  " Reviewers and researchers use Read only.";

const permissionProfile = z.enum(permissionProfiles).meta({
  title: "Codex permission profile",
  description: permissionHelp,
});

export const codexSettings = z
  .strictObject({
    permission_profile: permissionProfile.default("ask"),
    project_config: z
      .boolean()
      .meta({
        title: "Load project settings",
        description: "Load configuration and skills from trusted projects.",
      })
      .default(true),
    integrations: z
      .boolean()
      .meta({
        title: "Use integrations",
        description:
          "Load your Codex skills, MCP servers, apps, plugins and trusted hooks.",
      })
      .default(true),
    subagents: z
      .boolean()
      .meta({
        title: "Allow subagents",
        description:
          "Let Codex delegate work to native child agents within the task’s permissions.",
      })
      .default(true),
  })
  .prefault({});

export const startOptions = z.strictObject({
  permission_profile: z.enum(["inherit", ...permissionProfiles]).optional(),
  approval_decider: approvalDeciderSchema.optional(),
});

export const storedOptions = codexSettings.unwrap().extend({
  context_usage: contextUsageSchema.optional(),
  token_usage: sessionTokens.optional(),
  approval_decider: approvalDeciderSchema,
  effective: z
    .object({
      permission_profile: z.enum(permissionProfiles),
      model: z.string().optional(),
      effort: z.string().optional(),
      subagents: z.boolean(),
    })
    .optional(),
});

export function settingRow(key: keyof z.infer<typeof codexSettings>) {
  return {
    path: `providers.codex.${key}`,
    ...settingText(codexSettings.unwrap().shape[key]),
  };
}
