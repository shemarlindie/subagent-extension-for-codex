import type { ProviderDefinition } from "../../../core/shared/providers/registry.ts";
import { claudeMetadata } from "./metadata.ts";
import { claudeTaskFacts } from "./presentation.ts";
import { inheritHelp, withClaudePolicy } from "./settings-policy.ts";
import {
  claudeApprovalRows,
  claudeRestrictionsSection,
  claudeSettingsSchema,
} from "./settings.ts";

export const claudeDefinition = {
  id: "claude",
  metadata: claudeMetadata,
  taskFacts: claudeTaskFacts,
  settings: {
    schema: claudeSettingsSchema,
    approvalRows: claudeApprovalRows,
    restrictionSection: claudeRestrictionsSection,
    policy: { apply: withClaudePolicy, inheritHelp },
  },
} satisfies ProviderDefinition;
