import type { Settings } from "@anthropic-ai/claude-agent-sdk";

import { policyFacts } from "../../../../core/shared/providers/policy.ts";

/**
 * Policy keys the panel already shows or applies, by dotted path. A key under
 * one of these counts as covered too.
 */
const COVERED = [
  "permissions.disableBypassPermissionsMode",
  "permissions.disableAutoMode",
  "disableAutoMode",
  "availableModels",
  "availableModelsMatch",
  "enforceAvailableModels",
  "deniedModels",
  "allowManagedHooksOnly",
  "allowManagedPermissionRulesOnly",
  "model",
  "effortLevel",
  "maxEffortLevel",
  "modelSettings",
  "permissions.denyInsteadOfPrompting",
  "sandbox.enabled",
  "sandbox.failIfUnavailable",
  "sandbox.network.allowManagedDomainsOnly",
  "allowedMcpServers",
  "deniedMcpServers",
  "allowManagedMcpServersOnly",
  "managedMcpServers",
  "strictPluginOnlyCustomization",
  "permissions.allow",
  "permissions.deny",
  "permissions.ask",
  "permissions.blockReadsOutsideWorkingDirectories",
  "permissions.blockWritesOutsideWorkingDirectories",
  "claudeMd",
  "alwaysThinkingEnabled",
  "fallbackModel",
  // Tasks always pass a mode, so the managed default mode has no effect.
  "permissions.defaultMode",
];

/**
 * Top-level keys that can't change what a task does: terminal UI, sign-in and
 * provider routing, plugins and marketplaces, Remote Control, workflows,
 * attribution, retention and version bounds. A key Claude Code adds later
 * shows in "Also set" until someone sorts it.
 */
const IGNORED = new Set([
  "$schema",
  // Terminal UI
  "outputStyle",
  "viewMode",
  "language",
  "syntaxHighlightingDisabled",
  "maxProseWidth",
  "spellcheck",
  "terminalTitleFromRename",
  "statusLine",
  "subagentStatusLine",
  "prUrlTemplate",
  "footerLinksRegexes",
  "theme",
  "editorMode",
  "keybindingFlavor",
  "vimInsertModeRemaps",
  "verbose",
  "preferredNotifChannel",
  "autoScrollEnabled",
  "wheelScrollAccelerationEnabled",
  "showTurnDuration",
  "showMessageTimestamps",
  "showThinkingSummaries",
  "showClearContextOnPlanAccept",
  "terminalProgressBarEnabled",
  "tui",
  "prefersReducedMotion",
  "timeFormat",
  "timeZone",
  "companyAnnouncements",
  "feedbackSurveyRate",
  "feedbackDrafts",
  "emojiCompletionEnabled",
  "promptSuggestionEnabled",
  "defaultView",
  "inputNeededNotifEnabled",
  "agentPushNotifEnabled",
  "disableAgentView",
  "fileSuggestion",
  "teammateMode",
  "disableArtifact",
  "enableArtifact",
  // Sign-in and provider
  "apiKeyHelper",
  "proxyAuthHelper",
  "awsCredentialExport",
  "awsAuthRefresh",
  "gcpAuthRefresh",
  "otelHeadersHelper",
  "env",
  "gatewayInternalNetworks",
  "allowedProviders",
  "forceRemoteSettingsRefresh",
  "modelOverrides",
  "modelPricing",
  // Plugins and marketplaces
  "enabledPlugins",
  "prependPlugins",
  "appendPlugins",
  "pluginConfigs",
  "pluginTrustMessage",
  "pluginSuggestionMarketplaces",
  "extraKnownMarketplaces",
  "additionalMarketplaces",
  "strictKnownMarketplaces",
  "allowedMarketplaces",
  "blockedMarketplaces",
  "disableCommandPluginSources",
  "disableSideloadFlags",
  "syncClaudeAiPlugins",
  // Remote Control
  "remote",
  "remoteControlAtStartup",
  "disableRemoteControl",
  "isolatePeerMachines",
  "daemonColdStart",
  "crossSessionInbound",
  "autoUploadSessions",
  "channelsEnabled",
  "allowedChannelPlugins",
  "sshConfigs",
  "sshHostCommands",
  "disableDeepLinkRegistration",
  // Workflows
  "disableWorkflows",
  "enableWorkflows",
  "workflowSizeGuideline",
  "workflowKeywordTriggerEnabled",
  // Attribution
  "attribution",
  "attributionProject",
  "attributionProjectPolicy",
  "includeCoAuthoredBy",
  // Retention
  "cleanupPeriodDays",
  "desktopSessionCleanupPeriodDays",
  // Version bounds and how settings sources combine
  "autoUpdatesChannel",
  "minimumVersion",
  "requiredMinimumVersion",
  "requiredMaximumVersion",
  "managedSourcesBehavior",
  "parentSettingsBehavior",
]);

const isLogin = (key: string) => key.startsWith("forceLogin");

/** Groups whose nested keys are listed one by one. */
const NESTED = new Set(["permissions", "sandbox"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Every set key's dotted path, opening the nested groups. */
function setPaths(value: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, item]) => {
    if (item === undefined || item === null) return [];

    const path = prefix + key;
    const nested = NESTED.has(prefix.split(".")[0] || key);

    return nested && isObject(item) ? setPaths(item, `${path}.`) : [path];
  });
}

const covered = (path: string) =>
  COVERED.some((key) => path === key || path.startsWith(`${key}.`));

/** Set keys no row covers and that can affect tasks, for "Also set". */
export function otherPolicyKeys(policy: Settings) {
  return setPaths(policy).filter((path) => {
    const [top = path] = path.split(".");

    return !covered(path) && !IGNORED.has(top) && !isLogin(top);
  });
}

const sentences = (...parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).join(" ");

function sandboxNotes(sandbox: Settings["sandbox"]) {
  return sentences(
    sandbox?.enabled && "Bash runs in the sandbox.",
    sandbox?.failIfUnavailable && "A task stops when it can't run.",
    sandbox?.network?.allowManagedDomainsOnly &&
      "Only managed settings can add domains to the allowlist.",
  );
}

function serverNotes(policy: Settings) {
  return sentences(
    policy.allowManagedMcpServersOnly
      ? "Only managed settings can add servers to the allowlist."
      : !!(policy.allowedMcpServers || policy.deniedMcpServers) &&
          "Managed policy limits which servers run.",
    !!policy.managedMcpServers && "Managed policy adds servers.",
    !!policy.strictPluginOnlyCustomization &&
      "Only plugins can add servers and other customizations.",
  );
}

/** Describe managed settings without exposing rule text, instructions or server URLs. */
export function policyNotes(policy: Settings) {
  const { permissions, sandbox } = policy;
  const others = otherPolicyKeys(policy);

  return policyFacts({
    Hooks: policy.allowManagedHooksOnly && "Only managed hooks run.",
    "Permission rules": sentences(
      policy.allowManagedPermissionRulesOnly &&
        "Claude ignores permission rules from unmanaged settings files.",
      !!(permissions?.allow || permissions?.deny || permissions?.ask) &&
        "Managed policy sets permission rules for some tools.",
    ),
    "File access": sentences(
      permissions?.blockReadsOutsideWorkingDirectories &&
        "Reads outside the workspace are blocked.",
      permissions?.blockWritesOutsideWorkingDirectories &&
        "Writes outside the workspace are blocked.",
    ),
    Sandbox: sandboxNotes(sandbox),
    "MCP servers": serverNotes(policy),
    Instructions: !!policy.claudeMd && "Managed policy supplies instructions.",
    Thinking:
      policy.alwaysThinkingEnabled === false && "Extended thinking is off.",
    Fallback:
      !!policy.fallbackModel?.length &&
      "Another model runs when the chosen one is unavailable.",
    "Also set": others.length > 0 && others.join(", ") + ".",
  });
}
