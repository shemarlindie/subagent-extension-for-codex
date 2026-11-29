import { z } from "zod";

import { settingText } from "../../../core/shared/settings/setting-text.ts";
import { approvalDeciderSchema } from "../../../core/shared/tasks/model.ts";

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

export const permissionHelp =
  "Ask for approval sends eligible requests to the selected decision maker. Approve for me uses Codex’s automatic reviewer. Full access removes the command sandbox and skips approval prompts, including for MCP tools. Read only blocks writes by commands and file edits. Pre-approved MCP tools can still write. Reviewers and researchers use Read only.";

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
          "Load Codex user skills, MCP servers, plugins, apps and trusted hooks. Trusted hooks and pre-approved MCP tools can write even in Read only.",
      })
      .default(true),
    subagents: z
      .boolean()
      .meta({
        title: "Allow subagents",
        description:
          "Save your preference. Child agents stay off until workers can route their questions and approvals.",
      })
      .default(true),
  })
  .prefault({});

export const startOptions = z.strictObject({
  permission_profile: z.enum(["inherit", ...permissionProfiles]).optional(),
  approval_decider: approvalDeciderSchema.optional(),
});

export const storedOptions = codexSettings.unwrap().extend({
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
