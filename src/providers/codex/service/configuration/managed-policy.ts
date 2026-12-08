import { z } from "zod";

import { policyFacts } from "../../../../core/shared/providers/policy.ts";
import type { ProviderPolicy } from "../../../../core/shared/providers/types.ts";
import {
  permissionProfiles,
  profileLabels,
  type PermissionProfile,
} from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import {
  childPolicy,
  featureNotes,
  type featureEntry,
} from "./managed-features.ts";

export const requirements = z.object({
  requirements: z
    .object({
      network: z.object({}).nullish(),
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

export async function readRequirements(client: AppServerClient) {
  const result = await client.request("configRequirements/read", {});

  return requirements.parse(result).requirements;
}

export function policySummary(
  managed: Requirements,
  features?: z.infer<typeof featureEntry>[],
): ProviderPolicy | undefined {
  if (!managed) return undefined;
  const defaults = managed.models?.newThread;

  const blocked = permissionProfiles.flatMap((value) => {
    const reason = presetBlockReason(managed, value);

    if (!reason) return [];

    const fallback = effectiveProfile(managed, value);

    return [
      {
        value,
        reason,
        ...(fallback !== value && { fallback }),
      },
    ];
  });

  const required = managed.autoReview?.requiredOnModels;
  const ignored = managed.autoReview?.ignoreRules;

  return {
    managed: true,
    subagents: childPolicy(managed.featureRequirements),
    blocked,
    default_model: defaults?.model
      ? { id: defaults.model, name: defaults.model }
      : undefined,
    default_effort: defaults?.modelReasoningEffort ?? undefined,
    notes: [
      ...policyFacts({
        "Saved workspace access":
          blocked.some((entry) => entry.fallback) &&
          "A saved Ask for approval or Approve for me setting is limited to read only.",
        "Visual drafts":
          workspaceBlocked(managed) &&
          "Read-only workers can't write visual drafts.",
        "Default service tier": defaults?.serviceTier,
        "Automatic review":
          !!required?.length && `Required for ${required.join(", ")}.`,
        "Automatic review rules":
          !!ignored?.length &&
          `Command allow rules are ignored for ${ignored.join(", ")}.`,
        Instructions:
          managed.additionalDeveloperInstructions &&
          "Codex reports additional managed developer instructions.",
        "Allowed web search modes":
          managed.allowedWebSearchModes &&
          (managed.allowedWebSearchModes.join(", ") || "None"),
        Network: managed.network && "Codex reports managed network settings.",
      }),
      ...featureNotes(managed.featureRequirements, features),
    ],
  };
}

/** Build the native preset once for both managed-policy checks and thread creation. */
function nativePreset(mode: PermissionProfile) {
  const workspace = mode === "ask" || mode === "auto";

  const sandbox = {
    ask: "workspace-write",
    auto: "workspace-write",
    "full-access": "danger-full-access",
    "read-only": "read-only",
  }[mode];

  return {
    sandbox,
    permissions: workspace ? ":workspace" : `:${sandbox}`,
    approvalPolicy: workspace ? "on-request" : "never",
    approvalsReviewer: mode === "auto" ? "auto_review" : "user",
  } as const;
}

function presetBlockReason(managed: Requirements, mode: PermissionProfile) {
  if (!managed) return;

  const { sandbox, approvalsReviewer, approvalPolicy, permissions } =
    nativePreset(mode);

  if (managed.allowedSandboxModes?.includes(sandbox) === false) {
    return `Managed policy does not allow the ${sandbox} sandbox mode.`;
  }

  if (
    managed.allowedApprovalsReviewers?.includes(approvalsReviewer) === false
  ) {
    return `Managed policy does not list the ${approvalsReviewer} reviewer required by this preset.`;
  }

  if (managed.allowedApprovalPolicies?.includes(approvalPolicy) === false) {
    return `Managed policy does not allow the ${approvalPolicy} approval policy.`;
  }

  if (
    managed.allowedPermissionProfiles &&
    !managed.allowedPermissionProfiles[permissions]
  ) {
    return `Managed policy does not allow the ${permissions} permission profile.`;
  }

  if (
    mode === "auto" &&
    managed.featureRequirements?.guardian_approval === false
  ) {
    return "Managed policy disables guardian_approval, which Approve for me requires.";
  }

  return undefined;
}

/** Whether managed policy blocks the workspace sandbox or profile. */
function workspaceBlocked(managed: Requirements) {
  const sandboxModes = managed?.allowedSandboxModes;
  const profiles = managed?.allowedPermissionProfiles;

  return (
    (sandboxModes && !sandboxModes.includes("workspace-write")) ||
    (profiles && !profiles[":workspace"])
  );
}

function effectiveProfile(managed: Requirements, requested: PermissionProfile) {
  return (requested === "ask" || requested === "auto") &&
    workspaceBlocked(managed) &&
    !presetBlockReason(managed, "read-only")
    ? "read-only"
    : requested;
}

export function resolvePreset(
  managed: Requirements,
  requested: PermissionProfile,
) {
  const mode = effectiveProfile(managed, requested);

  const reason = presetBlockReason(managed, mode);

  if (reason) {
    throw new Error(`Codex cannot use ${profileLabels[requested]}. ${reason}`);
  }

  const { permissions, approvalPolicy, approvalsReviewer } = nativePreset(mode);

  // Read-only workers write visual drafts through the workspace profile,
  // unless managed policy blocks it.
  const drafts = mode === "read-only" && !workspaceBlocked(managed);

  return {
    mode,
    permissions: drafts ? ":workspace" : permissions,
    approvalPolicy,
    approvalsReviewer,
  };
}

/**
 * The folders a workspace profile writes, which replace its default roots.
 * Read-only workers write only visual drafts. Other profiles need none.
 */
export function workspaceRoots(
  { mode, permissions }: ReturnType<typeof resolvePreset>,
  cwd: string,
  drafts: string,
) {
  if (permissions !== ":workspace") return undefined;

  return mode === "read-only" ? [drafts] : [cwd, drafts];
}
