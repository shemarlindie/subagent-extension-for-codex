import type { ProviderDefinition } from "../../../core/shared/providers/registry.ts";

export const fixtureDefinition = {
  id: "fixture",
  settingsProvider: "claude",
  metadata: { displayName: "Fixture", cliName: "Fixture" },
} satisfies ProviderDefinition;
