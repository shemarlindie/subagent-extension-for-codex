import type { z } from "zod";

import type {
  PolicyGroup,
  SettingRow,
  SettingSection,
} from "../settings/document-contract.ts";
import type { TaskView } from "../tasks/model.ts";
import type { ProviderMetadata } from "./metadata.ts";
import type { ProviderPolicy } from "./types.ts";

/** How a provider's managed policy changes the settings document. */
interface ProviderSettingsPolicy {
  /** Facts for this provider in the shared Managed policy section. */
  describe: (policy: ProviderPolicy) => Omit<PolicyGroup, "title">;
  /** Apply available permission choices and warnings, including local limits. */
  settingRow: (
    row: SettingRow,
    policy: ProviderPolicy,
    values: unknown,
  ) => SettingRow;
  /** What Inherit lands on after provider and profile settings. */
  inheritHelp: (
    policy: ProviderPolicy | undefined,
    runtime: { model?: string; effort?: string; modelReasons?: boolean },
  ) => string[];
}

export interface ProviderDefinition {
  id: string;
  metadata: ProviderMetadata;
  /** A development worker may exercise another provider's settings. */
  settingsProvider?: string;
  settings?: {
    schema: z.ZodType<Record<string, unknown>>;
    approvalRows: SettingRow[];
    restrictionSection: SettingSection;
    policy: ProviderSettingsPolicy;
  };
  taskFacts?: (task: TaskView) => Record<string, string>;
}

type Definitions = readonly [ProviderDefinition, ...ProviderDefinition[]];

let definitions: Definitions | undefined;

export function registerProviders(providers: Definitions) {
  if (definitions) throw new Error("Providers already registered");
  definitions = providers;
}

export function providerDefinitions() {
  if (!definitions) {
    throw new Error("Register providers before reading their definitions");
  }

  return definitions;
}

export function providerSettingsFor(providers: string[]) {
  const definitions = providerDefinitions();

  const owners = definitions
    .filter(({ id }) => providers.includes(id))
    .map((definition) => definition.settingsProvider ?? definition.id);

  return definitions.flatMap(({ id, metadata, settings }) =>
    settings && owners.includes(id) ? [{ id, metadata, settings }] : [],
  );
}
