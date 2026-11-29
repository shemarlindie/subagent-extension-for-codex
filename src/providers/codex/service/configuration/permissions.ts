import { dirname, join } from "node:path";

import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import { storedOptions } from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import {
  configLayer,
  integrationConfig,
  workerIntegrations,
} from "./integrations.ts";
import { featureEntry, scopedFeatures } from "./managed-features.ts";
import { requirements, resolvePreset } from "./managed-policy.ts";
import { trustedSkillProject } from "./project-trust.ts";

const configRead = z.object({
  config: integrationConfig,
  layers: z.array(configLayer),
});

const skills = z.object({
  data: z.array(
    z.object({
      skills: z.array(
        z.object({ path: z.string(), enabled: z.boolean(), scope: z.string() }),
      ),
    }),
  ),
});

function disabledSkills(
  catalog: z.infer<typeof skills>,
  project: boolean,
  user: boolean,
) {
  return catalog.data.flatMap((entry) =>
    entry.skills
      .filter(
        (skill) =>
          skill.enabled &&
          (skill.scope === "repo" ? !project : skill.scope === "user" && !user),
      )
      .map((skill) => ({ path: skill.path, enabled: false })),
  );
}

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

  const [{ config, layers }, { requirements: managed }, features, catalog] =
    await Promise.all([
      client
        .request("config/read", { cwd, includeLayers: true })
        .then((value) => configRead.parse(value)),
      client
        .request("configRequirements/read", {})
        .then((value) => requirements.parse(value)),
      listEntries(client, "experimentalFeature/list", featureEntry),
      client
        .request("skills/list", { cwds: [cwd] })
        .then((value) => skills.parse(value)),
    ]);

  const projectLayers = layers.filter((layer) => layer.name.type === "project");
  const projectEnabled = projectLayers.some((layer) => !layer.disabledReason);

  if (projectEnabled && !options.project_config) {
    throw new Error(
      "Codex still applies project configuration. Check the project's trust settings.",
    );
  }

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

  const projectSkills =
    options.project_config &&
    (await trustedSkillProject(cwd, projectLayers, config.projects));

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
    ),
    agents: { enabled: false },
    notify: [],
    ...workerIntegrations(config, options.integrations),
    skills: {
      config: [
        ...(config.skills?.config ?? []),
        ...disabledSkills(catalog, projectSkills, options.integrations),
      ],
    },
    shell_environment_policy: {
      inherit: "core",
      set: {},
      include_only: ["PATH", "HOME", "LANG", "TMPDIR", "USER", "LOGNAME"],
    },
  };

  return {
    config: configOverrides,
    ...preset,
    model,
    effort,
  };
}
