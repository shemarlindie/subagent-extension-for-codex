import { z } from "zod";

import type { ProviderPolicy } from "../../../../core/shared/providers/types.ts";
import { conflictingChildPolicy } from "../../shared/settings.ts";

type FeatureRequirements = Record<string, boolean> | null | undefined;

// This is the tool surface the development worker qualifies with the pinned CLI.
const workerFeatures = new Set([
  "code_mode_host",
  "tool_call_mcp_elicitation",
  "guardian_approval",
  "default_mode_request_user_input",
  "shell_tool",
  "unified_exec",
  "write_stdin_approval",
  "reasoning_effort_override",
  "skill_search",
  "code_mode_host_output_truncation",
  "code_mode_interrupt",
]);

export function childPolicy(
  features: FeatureRequirements,
  agentsEnabled?: boolean | null,
): ProviderPolicy["subagents"] {
  const limits = ["multi_agent", "collab", "multi_agent_v2"].map(
    (name) => features?.[name],
  );

  if (limits.includes(false)) {
    return limits.includes(true) ? "conflict" : "disabled";
  }

  if (!limits.includes(true)) return undefined;

  return agentsEnabled === false ? "required-locally-disabled" : "required";
}

export const featureEntry = z.object({ name: z.string(), stage: z.string() });

// The qualified CLI also applies these legacy keys from lower config layers.
const featureAliases: Record<string, string> = {
  connectors: "apps",
  enable_experimental_windows_sandbox: "experimental_windows_sandbox",
  experimental_use_unified_exec_tool: "unified_exec",
  request_permissions: "exec_permission_approvals",
  imagegenext: "image_generation",
  collab: "multi_agent",
  memory_tool: "memories",
  telepathy: "chronicle",
  codex_hooks: "hooks",
};

// Leave native search mode and its legacy feature flags to Codex and managed policy.
const searchFeatures = new Set([
  "web_search",
  "web_search_request",
  "web_search_cached",
  "hosted_search_policy",
  "standalone_web_search",
]);

// These pinned CLI features configure native integration discovery, trust and approvals.
const integrationFeatures = new Set([
  "apps",
  "apps_early_resource_discovery",
  "auth_elicitation",
  "hooks",
  "plugins",
  "remote_plugin",
  "plugin_sharing",
  "recommended_plugins",
  "skill_mcp_dependency_install",
  "untrusted_as_tool_output",
  "multi_environment_mcp",
  "non_prefixed_mcp_tool_names",
]);

function isIntegration(name: string) {
  return integrationFeatures.has(name) || name.startsWith("mcp_");
}

function requiredFeatureError(name: string, canonical: string) {
  if (isIntegration(canonical)) {
    return (
      "Managed Codex feature " +
      name +
      " requires Use integrations in Settings."
    );
  }

  if (canonical === "multi_agent" || canonical === "multi_agent_v2") {
    return "Managed Codex policy requires child agents. Check Allow subagents and your Codex agent settings.";
  }

  return (
    "Managed Codex feature " +
    name +
    " conflicts with the worker's restricted tool set."
  );
}

export function scopedFeatures(
  catalog: z.infer<typeof featureEntry>[],
  features: FeatureRequirements,
  integrations: boolean,
  subagents = false,
) {
  if (childPolicy(features) === "conflict") {
    throw new Error(conflictingChildPolicy);
  }

  const inherited = (name: string) => {
    const canonical = featureAliases[name] ?? name;

    return (
      searchFeatures.has(name) || (integrations && isIntegration(canonical))
    );
  };

  const entries = catalog
    .filter(
      (feature) => feature.stage !== "removed" && !inherited(feature.name),
    )
    .map(({ name }) => [
      name,
      name === "multi_agent" ? subagents : workerFeatures.has(name),
    ]);

  const flags: Record<string, boolean> = Object.fromEntries(entries);
  if (subagents && features?.multi_agent_v2) flags.multi_agent_v2 = true;

  for (const [name, required] of Object.entries(features ?? {})) {
    if (inherited(name)) continue;
    const canonical = featureAliases[name] ?? name;

    if (required && !flags[canonical]) {
      throw new Error(requiredFeatureError(name, canonical));
    }

    flags[canonical] = required;
  }

  if (!flags.code_mode_host) {
    throw new Error("The Codex worker requires the native code-mode host.");
  }

  // Without elicitation Codex sends MCP approvals as ordinary questions to the parent.
  if (integrations && !flags.tool_call_mcp_elicitation) {
    throw new Error(
      "Use integrations requires native one-time MCP confirmations (tool_call_mcp_elicitation).",
    );
  }

  for (const [alias, canonical] of Object.entries(featureAliases)) {
    if (inherited(alias)) continue;
    flags[alias] = flags[canonical] ?? false;
  }

  return flags;
}

export function featureNotes(
  features: FeatureRequirements,
  catalog?: z.infer<typeof featureEntry>[],
) {
  const notes: ProviderPolicy["notes"] = [];
  const entries = Object.entries(features ?? {});
  if (!entries.length) return notes;

  for (const enabled of [true, false]) {
    const names = entries
      .filter(([, required]) => required === enabled)
      .map(([name]) => name);

    if (names.length) {
      notes.push({
        label: enabled ? "Required features" : "Disabled features",
        detail: names.join(", "),
      });
    }
  }

  // The restriction row already explains contradictory child requirements.
  if (childPolicy(features) === "conflict") return notes;

  if (!catalog) {
    notes.push({
      label: "Worker availability",
      detail:
        "The extension couldn't check these managed features against the worker.",
    });

    return notes;
  }

  try {
    scopedFeatures(catalog, features, true, true);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    notes.push({ label: "Worker availability", detail: error.message });
  }

  return notes;
}
