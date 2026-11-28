import type { ProviderRegistration } from "../../../core/service/features/providers/registration.js";
import { setting } from "../../../core/service/platform/service/environment.js";
import { claudeDefinition } from "../shared/definition.js";
import { ClaudeAgentProvider } from "./runtime/provider.js";

export const claudeRegistration = {
  id: claudeDefinition.id,
  create: () =>
    new ClaudeAgentProvider(
      undefined,
      undefined,
      setting("FULL_EVENTS") === "1",
    ),
} satisfies ProviderRegistration;
