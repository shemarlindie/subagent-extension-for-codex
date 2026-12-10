import type { ProviderDefinition } from "../../../core/shared/providers/registry.ts";
import { claudeMetadata } from "./metadata.ts";
import { claudeTaskFacts } from "./presentation.ts";
import { approvalRow, describePolicy, inheritHelp } from "./settings-policy.ts";
import { claudeSettingRows, claudeSettingsSchema } from "./settings.ts";

export const claudeDefinition = {
  id: "claude",
  metadata: claudeMetadata,
  taskFacts: claudeTaskFacts,
  settings: {
    schema: claudeSettingsSchema,
    rows: claudeSettingRows,
    policy: { settingRow: approvalRow, describe: describePolicy, inheritHelp },
  },
} satisfies ProviderDefinition;
