import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import {
  profileLabels,
  type PermissionProfile,
} from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import type { ExecutionState } from "../runtime/turn-context.ts";
import { workerIntegrations } from "./integrations.ts";
import {
  childPolicy,
  featureEntry,
  scopedFeatures,
} from "./managed-features.ts";
import {
  readRequirements,
  resolvePreset,
  type Requirements,
} from "./managed-policy.ts";
import { readWorkspaceSkills } from "./workspace-skills.ts";

/** Report a managed reduction once until the task regains its requested access. */
function permissionLimit(
  requested: PermissionProfile,
  effective: PermissionProfile,
  previous?: PermissionProfile,
): EventPayloadMap["agent.limited"] | undefined {
  if (effective === requested || effective === previous) return undefined;

  return {
    setting: "permission_profile",
    requested,
    effective,
    reason: `Running with ${profileLabels[effective]}. Managed policy blocks the workspace write access required by ${profileLabels[requested]}.`,
  };
}

const explicit = (value: string | undefined) =>
  value && value !== "default" ? value : undefined;

/**
 * A profile that extends the preset's built-in one with write access to the
 * task's visual drafts, defined in the thread's config. Full access already
 * writes there. A managed list of allowed profiles keeps the built-in one,
 * since it can't list this one.
 */
function draftsProfile(
  permissions: string,
  drafts: string,
  managed: Requirements,
) {
  if (
    permissions === ":danger-full-access" ||
    managed?.allowedPermissionProfiles
  ) {
    return { permissions, config: {} };
  }

  const name = `subx-${permissions.slice(1)}`;
  const profile = { extends: permissions, filesystem: { [drafts]: "write" } };

  return { permissions: name, config: { permissions: { [name]: profile } } };
}

/** Resolve each new thread against its current layers. Only sanitized overrides leave this function. */
export async function threadPolicy(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState["policy"],
) {
  const { task } = ctx;

  const [{ config, overrides, available, options }, managed, features] =
    await Promise.all([
      readWorkspaceSkills(client, task),
      readRequirements(client),
      listEntries(client, "experimentalFeature/list", featureEntry),
    ]);

  const requested = readOnlyRole(task.worker_profile)
    ? "read-only"
    : options.permission_profile;

  const preset = resolvePreset(managed, requested);

  const { permissions, config: profileConfig } = draftsProfile(
    preset.permissions,
    ctx.visuals.drafts,
    managed,
  );

  const defaults = managed?.models?.newThread;

  const model = explicit(task.model)
    ? state.model
    : (defaults?.model ?? config.model ?? state.model);

  const effort =
    explicit(task.reasoning_effort) ??
    defaults?.modelReasoningEffort ??
    config.model_reasoning_effort ??
    undefined;

  const managedChildren = childPolicy(managed?.featureRequirements);

  const subagents = managedChildren
    ? managedChildren === "required"
    : options.subagents && config.agents?.enabled !== false;

  const configOverrides: Record<string, unknown> = {
    ...(effort && { model_reasoning_effort: effort }),
    features: scopedFeatures(
      features,
      managed?.featureRequirements,
      options.integrations,
      subagents,
    ),
    ...(!subagents && { agents: { enabled: false } }),
    notify: [],
    ...profileConfig,
    ...workerIntegrations(config, options.integrations),
    skills: {
      config: overrides,
    },
  };

  return {
    available,
    config: configOverrides,
    limited: permissionLimit(
      requested,
      preset.mode,
      options.effective?.permission_profile,
    ),
    effective: { ...preset, permissions, subagents, model, effort },
  };
}
