import { z } from "zod";

import { settingText } from "../../../core/shared/settings/setting-text.ts";
import { approvalDeciderSchema } from "../../../core/shared/tasks/model.ts";

const accessModes = ["read-only", "workspace-write"] as const;

export const profileChoices = [
  { value: "read-only", label: "Read only" },
  { value: "workspace-write", label: "Workspace write" },
];

const permissionProfile = z.enum(accessModes).meta({
  title: "Codex permission profile",
  description:
    "Implementers inherit this profile. Reviewers and researchers have read-only access.",
});

export const codexSettings = z
  .strictObject({
    permission_profile: permissionProfile.default("workspace-write"),
    project_config: z
      .boolean()
      .meta({
        title: "Project configuration",
        description:
          "Use configuration and skills from trusted projects within the task's permissions.",
      })
      .default(false),
    integrations: z
      .boolean()
      .meta({
        title: "User integrations",
        description:
          "Allow user skills and local MCP servers that can run inside the task sandbox.",
      })
      .default(false),
    subagents: z
      .boolean()
      .meta({
        title: "Native child agents",
        description:
          "Save your preference for native child agents. Delegated tasks run without children until child input routing is available.",
      })
      .default(false),
  })
  .prefault({});

export const startOptions = z.strictObject({
  permission_profile: z.enum(["inherit", ...accessModes]).optional(),
  approval_decider: approvalDeciderSchema.optional(),
});

export const storedOptions = codexSettings.unwrap().extend({
  approval_decider: approvalDeciderSchema,
  effective: z
    .object({
      permission_profile: z.enum(accessModes),
      approvals: z.string().optional(),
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
