import { z } from "zod";

import type { ProviderPolicy } from "../../../../core/shared/providers/types.ts";

type FeatureRequirements = Record<string, boolean> | null | undefined;

// This is the tool surface the development worker qualifies with the pinned CLI.
const workerFeatures = new Set([
  "code_mode_host",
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

export const featureEntry = z.object({ name: z.string(), stage: z.string() });

// The qualified CLI also applies these legacy keys from lower config layers.
const featureAliases: Record<string, string> = {
  connectors: "apps",
  enable_experimental_windows_sandbox: "experimental_windows_sandbox",
  experimental_use_unified_exec_tool: "unified_exec",
  request_permissions: "exec_permission_approvals",
  web_search: "web_search_request",
  imagegenext: "image_generation",
  collab: "multi_agent",
  memory_tool: "memories",
  telepathy: "chronicle",
  codex_hooks: "hooks",
};

export function scopedFeatures(
  catalog: z.infer<typeof featureEntry>[],
  features: FeatureRequirements,
) {
  const entries = catalog
    .filter((feature) => feature.stage !== "removed")
    .map(({ name }) => [name, workerFeatures.has(name)]);

  const flags: Record<string, boolean> = Object.fromEntries(entries);

  for (const [name, required] of Object.entries(features ?? {})) {
    const canonical = featureAliases[name] ?? name;

    if (required && !flags[canonical]) {
      throw new Error(
        "Managed Codex feature " +
          name +
          " conflicts with the worker's restricted tool set.",
      );
    }

    flags[canonical] = required;
  }

  if (!flags.code_mode_host) {
    throw new Error("The Codex worker requires the native code-mode host.");
  }

  for (const [alias, canonical] of Object.entries(featureAliases)) {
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

  if (!catalog) {
    notes.push({
      label: "Worker availability",
      detail:
        "The extension couldn't check these managed features against the worker.",
    });

    return notes;
  }

  try {
    scopedFeatures(catalog, features);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    notes.push({ label: "Worker availability", detail: error.message });
  }

  return notes;
}
