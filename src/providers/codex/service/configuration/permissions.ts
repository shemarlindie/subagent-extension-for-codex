import { dirname, join } from "node:path";

import type { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import {
  childConfigConflict,
  managedChildValue,
  storedOptions,
} from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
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

function allowChildren(
  features: z.infer<typeof featureEntry>[],
  required: Record<string, boolean> | null | undefined,
  requested: boolean,
  configEnabled: boolean | null | undefined,
) {
  const policy = childPolicy(required);

  if (policy === "required" && configEnabled === false) {
    throw new Error(childConfigConflict);
  }

  return (
    (managedChildValue(policy) ?? requested) &&
    configEnabled !== false &&
    features.some(
      (feature) =>
        feature.name === "multi_agent" && feature.stage !== "removed",
    )
  );
}

/** Resolve each new thread against its current layers. Only sanitized overrides leave this function. */
export async function threadPolicy(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState["policy"],
  data: string,
) {
  const cwd = ctx.task.workspace;

  if (!cwd || !state.executable) {
    throw new Error("Missing Codex workspace or executable.");
  }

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

  const preset = resolvePreset(
    managed,
    readOnlyRole(ctx.task.worker_profile)
      ? "read-only"
      : options.permission_profile,
    state.permissions,
  );

  const grant = preset.mode === "read-only" ? "read" : "write";

  // A root deny also blocks approved one-time access outside the workspace.
  const fileSystem = {
    ...(preset.mode === "read-only" && { ":root": "deny" }),
    ":minimal": "read",
    [dirname(state.executable)]: "read",
    [cwd]: grant,
    [join(ctx.task.repository, ".git")]: "read",
    [join(cwd, ".git")]: "read",
    [join(cwd, ".agents")]: "read",
    [join(cwd, ".codex")]: "read",
    [data]: "deny",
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

  const subagents = allowChildren(
    features,
    managed?.featureRequirements,
    options.subagents,
    config.agents?.enabled,
  );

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
    ...preset,
    subagents,
    model,
    effort,
  };
}
