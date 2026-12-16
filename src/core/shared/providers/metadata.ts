import type { reasoningLevels } from "../tasks/reasoning.ts";
import { providerDefinitions } from "./registry.ts";

/** Serializable presentation contract for built-in providers; no SDK objects. */
export interface ProviderMetadata {
  displayName: string;
  /** Names that find all of the provider's models in model search, such as its company. */
  searchKeywords?: string[];
  /** CLI diagnostics offered in About. */
  cliName?: string;
  /** The terminal command that signs in again when the credential ends. */
  signInCommand?: string;
  defaultEffortLevels?: (typeof reasoningLevels)[number][];
  costBudgetHelp?: string;
  nativePermissions?: {
    permissionOption: string;
    readOnlyMode?: string;
    /** Present when read-only roles require this mode. Explains its scope in the task form. */
    requiredReadOnlyModeHelp?: string;
    /** The settings path of the saved native permission mode. */
    permissionSetting: string;
    approvalDeciderOption?: string;
    /** A Bash sandbox toggle: its task option, settings path and help. */
    sandbox?: { option: string; setting: string; help: string };
    options: { value: string; label: string; shortLabel?: string }[];
    formTitle?: string;
    formHelp?: string;
    help: string;
    approvalDecider: boolean;
    approvalDeciderHelp?: string;
  };
}

export const providerMetadata = (id: string, metadata?: ProviderMetadata) =>
  metadata ??
  providerDefinitions().find((definition) => definition.id === id)?.metadata;

/** The names that find all of a provider's models in model search. */
export const modelSearchKeywords = (provider?: string) =>
  provider ? providerMetadata(provider)?.searchKeywords : undefined;

/**
 * The mode a read-only profile runs in. Falls back to the registered provider
 * because a previous release's worker metadata omits it.
 */
export const readOnlyPermissionMode = (
  id: string,
  metadata?: ProviderMetadata,
) =>
  metadata?.nativePermissions?.readOnlyMode ??
  providerMetadata(id)?.nativePermissions?.readOnlyMode;
