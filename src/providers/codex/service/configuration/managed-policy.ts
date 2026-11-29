import { z } from "zod";

import type { ProviderPolicy } from "../../../../core/shared/providers/types.ts";
import {
  permissionProfiles,
  type PermissionProfile,
} from "../../shared/settings.ts";

export const requirements = z.object({
  requirements: z
    .object({
      network: z
        .object({
          enabled: z.boolean().nullish(),
          dangerouslyAllowAllUnixSockets: z.boolean().nullish(),
          allowUnixSockets: z.array(z.string()).nullish(),
        })
        .nullish(),
      allowedSandboxModes: z.array(z.string()).nullish(),
      allowedPermissionProfiles: z.record(z.string(), z.boolean()).nullish(),
      allowedApprovalsReviewers: z.array(z.string()).nullish(),
      allowedApprovalPolicies: z.array(z.unknown()).nullish(),
      featureRequirements: z.record(z.string(), z.boolean()).nullish(),
      models: z
        .object({
          newThread: z
            .object({
              model: z.string().nullish(),
              modelReasoningEffort: z.string().nullish(),
            })
            .nullish(),
        })
        .nullish(),
    })
    .nullable(),
});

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
  managed: Requirements,
) {
  const entries = catalog
    .filter((feature) => feature.stage !== "removed")
    .map(({ name }) => [name, workerFeatures.has(name)]);

  const flags: Record<string, boolean> = Object.fromEntries(entries);

  for (const [name, required] of Object.entries(
    managed?.featureRequirements ?? {},
  )) {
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

type Requirements = z.infer<typeof requirements>["requirements"];

export function policySummary(
  managed: Requirements,
): ProviderPolicy | undefined {
  if (!managed) return undefined;
  const defaults = managed.models?.newThread;

  const blocked = permissionProfiles
    .filter((mode) => !allowedPreset(managed, mode))
    .map((value) => ({ value, reason: "Disabled by managed Codex policy." }));

  return {
    managed: true,
    blocked,
    default_model: defaults?.model
      ? { id: defaults.model, name: defaults.model }
      : undefined,
    default_effort: defaults?.modelReasoningEffort ?? undefined,
    notes: managed.allowedPermissionProfiles
      ? [
          {
            label: "Delegated profiles",
            detail:
              "Managed policy restricts named permission profiles. Ask your administrator about delegated workers.",
          },
        ]
      : [],
  };
}

function checkManagedTools(managed: Requirements) {
  const network = managed?.network;

  if (
    network?.enabled ||
    network?.dangerouslyAllowAllUnixSockets ||
    network?.allowUnixSockets?.length
  ) {
    throw new Error(
      "Managed network access conflicts with the worker's isolated filesystem and socket policy.",
    );
  }
}

const presets = {
  "read-only": {
    sandbox: "read-only",
    approvalPolicy: "never",
    approvalsReviewer: "user",
  },
  ask: {
    sandbox: "workspace-write",
    approvalPolicy: "on-request",
    approvalsReviewer: "user",
  },
  auto: {
    sandbox: "workspace-write",
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
  },
  "full-access": {
    sandbox: "danger-full-access",
    approvalPolicy: "never",
    approvalsReviewer: "user",
  },
} as const;

function allowedPreset(managed: Requirements, mode: PermissionProfile) {
  const preset = presets[mode];

  return (
    (!managed?.allowedSandboxModes ||
      managed.allowedSandboxModes.includes(preset.sandbox)) &&
    (!managed?.allowedApprovalsReviewers ||
      managed.allowedApprovalsReviewers.includes(preset.approvalsReviewer)) &&
    (!managed?.allowedApprovalPolicies ||
      managed.allowedApprovalPolicies.includes(preset.approvalPolicy)) &&
    (mode !== "full-access" ||
      !managed?.allowedPermissionProfiles ||
      managed.allowedPermissionProfiles[":danger-full-access"]) &&
    (mode !== "auto" ||
      managed?.featureRequirements?.guardian_approval !== false)
  );
}

export function resolvePreset(
  managed: Requirements,
  requested: PermissionProfile,
  scopedProfile: string,
) {
  const mode =
    requested !== "full-access" &&
    managed?.allowedSandboxModes?.includes("read-only") &&
    !managed.allowedSandboxModes.includes(presets[requested].sandbox)
      ? "read-only"
      : requested;

  if (!allowedPreset(managed, mode)) {
    throw new Error(
      "Managed Codex policy prevents the selected permission profile.",
    );
  }

  const permissions =
    mode === "full-access" ? ":danger-full-access" : scopedProfile;

  if (
    managed?.allowedPermissionProfiles &&
    !managed.allowedPermissionProfiles[permissions]
  ) {
    throw new Error(
      "Managed Codex policy does not allow this task's permission profile.",
    );
  }

  if (mode !== "full-access") checkManagedTools(managed);
  const { approvalPolicy, approvalsReviewer } = presets[mode];

  return { mode, permissions, approvalPolicy, approvalsReviewer };
}
