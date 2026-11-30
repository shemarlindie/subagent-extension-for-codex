import { z } from "zod";

import type { ProviderPolicy } from "../../../../core/shared/providers/types.ts";
import {
  permissionProfiles,
  profileLabels,
  type PermissionProfile,
} from "../../shared/settings.ts";
import {
  childPolicy,
  featureNotes,
  type featureEntry,
} from "./managed-features.ts";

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
      additionalDeveloperInstructions: z.string().nullish(),
      allowedWebSearchModes: z.array(z.string()).nullish(),
      allowedSandboxModes: z.array(z.string()).nullish(),
      allowedPermissionProfiles: z.record(z.string(), z.boolean()).nullish(),
      allowedApprovalsReviewers: z.array(z.string()).nullish(),
      allowedApprovalPolicies: z.array(z.unknown()).nullish(),
      featureRequirements: z.record(z.string(), z.boolean()).nullish(),
      autoReview: z
        .object({
          requiredOnModels: z.array(z.string()).nullish(),
          ignoreRules: z.array(z.string()).nullish(),
        })
        .nullish(),
      models: z
        .object({
          newThread: z
            .object({
              model: z.string().nullish(),
              modelReasoningEffort: z.string().nullish(),
              serviceTier: z.string().nullish(),
            })
            .nullish(),
        })
        .nullish(),
    })
    .nullable(),
});

type Requirements = z.infer<typeof requirements>["requirements"];

export function policySummary(
  managed: Requirements,
  features?: z.infer<typeof featureEntry>[],
  agentsEnabled?: boolean | null,
): ProviderPolicy | undefined {
  if (!managed) return undefined;
  const defaults = managed.models?.newThread;

  const blocked = permissionProfiles.flatMap((value) => {
    const reason = presetBlockReason(managed, value);

    if (!reason) return [];

    const fallback = effectiveProfile(managed, value);
    const limited = fallback !== value && !presetBlockReason(managed, fallback);

    return [
      {
        value,
        reason,
        ...(limited && { fallback }),
      },
    ];
  });

  return {
    managed: true,
    subagents: childPolicy(managed.featureRequirements, agentsEnabled),
    blocked,
    default_model: defaults?.model
      ? { id: defaults.model, name: defaults.model }
      : undefined,
    default_effort: defaults?.modelReasoningEffort ?? undefined,
    notes: [
      ...policyNotes(
        managed,
        blocked.some((entry) => entry.fallback),
      ),
      ...featureNotes(managed.featureRequirements, features),
    ],
  };
}

function policyNotes(
  managed: NonNullable<Requirements>,
  savedWorkspaceLimited: boolean,
) {
  const defaults = managed.models?.newThread;
  const notes: ProviderPolicy["notes"] = [];

  if (savedWorkspaceLimited) {
    notes.push({
      label: "Saved workspace access",
      detail:
        "A saved Ask for approval or Approve for me setting is limited to read only.",
    });
  }

  if (managed.allowedPermissionProfiles) {
    notes.push({
      label: "Delegated profiles",
      detail:
        "Sandboxed tasks require a task-specific permission profile on the managed allowlist.",
    });
  }

  if (defaults?.serviceTier) {
    notes.push({ label: "Default service tier", detail: defaults.serviceTier });
  }

  if (managed.autoReview?.requiredOnModels?.length) {
    notes.push({
      label: "Automatic review",
      detail: `Required for ${managed.autoReview.requiredOnModels.join(", ")}.`,
    });
  }

  if (managed.autoReview?.ignoreRules?.length) {
    notes.push({
      label: "Automatic review rules",
      detail: `Command allow rules are ignored for ${managed.autoReview.ignoreRules.join(", ")}.`,
    });
  }

  if (managed.additionalDeveloperInstructions) {
    notes.push({
      label: "Instructions",
      detail: "Codex reports additional managed developer instructions.",
    });
  }

  if (managed.allowedWebSearchModes) {
    notes.push({
      label: "Allowed web search modes",
      detail: managed.allowedWebSearchModes.join(", ") || "None",
    });
  }

  if (managed.network) {
    notes.push({
      label: "Network",
      detail: conflictsWithSandbox(managed.network)
        ? "Managed network or socket access prevents sandboxed workers from starting."
        : "Codex reports managed network settings.",
    });
  }

  return notes;
}

function conflictsWithSandbox(
  network: NonNullable<NonNullable<Requirements>["network"]>,
) {
  return (
    network.enabled ||
    network.dangerouslyAllowAllUnixSockets ||
    Boolean(network.allowUnixSockets?.length)
  );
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

function presetBlockReason(managed: Requirements, mode: PermissionProfile) {
  const preset = presets[mode];

  if (
    managed?.allowedSandboxModes &&
    !managed.allowedSandboxModes.includes(preset.sandbox)
  ) {
    return `Managed policy does not allow the ${preset.sandbox} sandbox mode.`;
  }

  if (
    managed?.allowedApprovalsReviewers &&
    !managed.allowedApprovalsReviewers.includes(preset.approvalsReviewer)
  ) {
    return `Managed policy does not list the ${preset.approvalsReviewer} reviewer required by this preset.`;
  }

  if (
    managed?.allowedApprovalPolicies &&
    !managed.allowedApprovalPolicies.includes(preset.approvalPolicy)
  ) {
    return `Managed policy does not allow the ${preset.approvalPolicy} approval policy.`;
  }

  if (
    mode === "full-access" &&
    managed?.allowedPermissionProfiles &&
    !managed.allowedPermissionProfiles[":danger-full-access"]
  ) {
    return "Managed policy does not allow the Full access permission profile.";
  }

  if (
    mode === "auto" &&
    managed?.featureRequirements?.guardian_approval === false
  ) {
    return "Managed policy disables guardian_approval, which Approve for me requires.";
  }

  return undefined;
}

function effectiveProfile(managed: Requirements, requested: PermissionProfile) {
  return requested !== "full-access" &&
    managed?.allowedSandboxModes?.includes("read-only") &&
    !managed.allowedSandboxModes.includes(presets[requested].sandbox)
    ? "read-only"
    : requested;
}

export function resolvePreset(
  managed: Requirements,
  requested: PermissionProfile,
  scopedProfile: string,
) {
  const mode = effectiveProfile(managed, requested);

  const reason = presetBlockReason(managed, mode);

  if (reason) {
    throw new Error(`Codex cannot use ${profileLabels[requested]}. ${reason}`);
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

  if (
    mode !== "full-access" &&
    managed?.network &&
    conflictsWithSandbox(managed.network)
  ) {
    throw new Error(
      "Managed network access conflicts with the worker's isolated filesystem and socket policy.",
    );
  }

  const { approvalPolicy, approvalsReviewer } = presets[mode];

  return { mode, permissions, approvalPolicy, approvalsReviewer };
}
