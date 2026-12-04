import { z } from "zod";

import { contextUsageSchema } from "../../../core/shared/providers/session-reports.ts";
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
  project_trust_from_turn: z.number().int().positive().optional(),
  context_usage: contextUsageSchema.optional(),
  token_usage: sessionTokens.optional(),
  approval_decider: approvalDeciderSchema,
  effective: z
    .object({
      home: z.string().optional(),
      permission_profile: z.enum(permissionProfiles),
      model: z.string().optional(),
      effort: z.string().optional(),
      subagents: z.boolean(),
    })
    .optional(),
});

/** A user grant starts at a turn boundary, including when an earlier turn reconnects. */
export function loadProjectSettings(
  options: { project_config: boolean; project_trust_from_turn?: number },
  turn: number,
) {
  return (
    options.project_config && turn >= (options.project_trust_from_turn ?? 0)
  );
}

export function settingRow(key: keyof z.infer<typeof codexSettings>) {
  return {
    path: `providers.codex.${key}`,
    ...settingText(codexSettings.unwrap().shape[key]),
  };
}
