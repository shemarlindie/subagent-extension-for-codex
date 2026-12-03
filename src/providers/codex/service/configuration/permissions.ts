import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { within } from "../../../../core/service/features/workspaces/workspace.ts";
import { adminTokenPath } from "../../../../core/service/platform/service/token.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import {
  profileLabels,
  storedOptions,
  type PermissionProfile,
} from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import { executionWorkspace } from "../runtime/session-root.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { runtimeReads } from "./executable.ts";
import { integrationConfig, workerIntegrations } from "./integrations.ts";
import {
  childPolicy,
  featureEntry,
  scopedFeatures,
} from "./managed-features.ts";
import { requirements, resolvePreset } from "./managed-policy.ts";
import { readWorkspaceSkills } from "./workspace-skills.ts";

function modelSettings(
  task: RunContext["task"],
  catalogModel: string,
  config: z.infer<typeof integrationConfig>,
  defaults:
    | { model?: string | null; modelReasoningEffort?: string | null }
    | null
    | undefined,
) {
  const model =
    task.model && task.model !== "default"
      ? catalogModel
      : (defaults?.model ?? config.model ?? catalogModel);

  const effort =
    !task.reasoning_effort || task.reasoning_effort === "default"
      ? (defaults?.modelReasoningEffort ??
        config.model_reasoning_effort ??
        undefined)
      : task.reasoning_effort;

  return { model, effort };
}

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

/** Linux hides nested read grants beneath a denied folder. Protect service state alongside task files. */
export async function serviceFileRules(
  data: string,
  workspace: string,
  platform: NodeJS.Platform,
) {
  if (platform !== "linux") return { [data]: "deny" };

  const enclosing = within(workspace, data);
  const backups = join(data, "backups");
  const staged = join(data, "attachments", "staged");

  // An enclosing workspace makes the service directory read-only. Codex needs
  // existing directories to mask uploads and backups created during a command.
  if (enclosing) {
    await Promise.all(
      [backups, staged].map((path) =>
        mkdir(path, { recursive: true, mode: 0o700 }),
      ),
    );
  }

  return {
    ...(enclosing && { [data]: "read" }),
    [adminTokenPath(data) + "*"]: "deny",
    [join(data, "service*")]: "deny",
    [join(data, "timing.jsonl*")]: "deny",
    [backups]: "deny",
    [join(data, "codex-workers")]: "deny",
    [staged]: "deny",
  };
}

/** Resolve each new thread against its current layers. Only sanitized overrides leave this function. */
export async function threadPolicy(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState["policy"],
  dataDirectory: string,
) {
  if (!ctx.task.workspace || !state.executable) {
    throw new Error("Missing Codex workspace or executable.");
  }

  const cwd = await executionWorkspace(ctx.task);
  const options = storedOptions.parse(ctx.task.provider_options?.codex);

  const [
    { config, overrides, available },
    { requirements: managed },
    features,
  ] = await Promise.all([
    readWorkspaceSkills(client, ctx.task),
    client
      .request("configRequirements/read", {})
      .then((value) => requirements.parse(value)),
    listEntries(client, "experimentalFeature/list", featureEntry),
  ]);

  const requested = readOnlyRole(ctx.task.worker_profile)
    ? "read-only"
    : options.permission_profile;

  const preset = resolvePreset(managed, requested, state.permissions);
  const grant = preset.mode === "read-only" ? "read" : "write";

  // A root deny also blocks approved one-time access outside the workspace.
  const fileSystem = {
    ...(preset.mode === "read-only" && { ":root": "deny" }),
    ":minimal": "read",
    ...(await runtimeReads(state.executable)),
    [cwd]: grant,
    [join(ctx.task.repository, ".git")]: "read",
    [join(cwd, ".git")]: "read",
    [join(cwd, ".agents")]: "read",
    [join(cwd, ".codex")]: "read",
    ...(await serviceFileRules(
      await realpath(dataDirectory),
      cwd,
      process.platform,
    )),
    [state.home]: "deny",
    [ctx.attachments]: "read",
  };

  const { model, effort } = modelSettings(
    ctx.task,
    state.model,
    config,
    managed?.models?.newThread,
  );

  if (Object.keys(config.shell_environment_policy?.set ?? {}).length) {
    throw new Error(
      "Remove custom shell environment assignments before running a restricted Codex worker.",
    );
  }

  const managedChildren = childPolicy(managed?.featureRequirements);

  const subagents = managedChildren
    ? managedChildren === "required"
    : options.subagents && config.agents?.enabled !== false;

  const configOverrides: Record<string, unknown> = {
    ...(effort && { model_reasoning_effort: effort }),
    default_permissions: preset.permissions,
    permissions: {
      [state.permissions]: {
        filesystem: fileSystem,
        network: { enabled: false },
      },
    },
    features: scopedFeatures(
      features,
      managed?.featureRequirements,
      options.integrations,
      subagents,
    ),
    ...(!subagents && { agents: { enabled: false } }),
    notify: [],
    ...workerIntegrations(config, options.integrations),
    skills: {
      config: overrides,
    },
    shell_environment_policy: {
      inherit: "core",
      set: {},
      include_only: ["PATH", "HOME", "LANG", "TMPDIR", "USER", "LOGNAME"],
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
    effective: { ...preset, subagents, model, effort },
  };
}
