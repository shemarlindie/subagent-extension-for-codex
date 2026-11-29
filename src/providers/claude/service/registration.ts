import type { ProviderRegistration } from "../../../core/service/features/providers/registration.ts";
import { setting } from "../../../core/service/platform/service/environment.ts";
import { claudeDefinition } from "../shared/definition.ts";
import { ClaudeAgentProvider } from "./runtime/provider.ts";

export const claudeRegistration = {
  id: claudeDefinition.id,
  create: () =>
    new ClaudeAgentProvider(
      undefined,
      undefined,
      setting("FULL_EVENTS") === "1",
    ),
} satisfies ProviderRegistration;
