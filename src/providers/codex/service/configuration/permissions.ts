import { dirname, join } from "node:path";

import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import { storedOptions } from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import {
  checkRequestedIntegrations,
  configLayer,
  integrationConfig,
  scopedServers,
} from "./integrations.ts";
import {
  featureEntry,
  managedApprovals,
  requirements,
  scopedFeatures,
} from "./managed-policy.ts";
import { projectTrust } from "./project-trust.ts";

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

function effectiveMode(
  role: RunContext["task"]["worker_profile"],
  requested: "workspace-write" | "read-only",
  allowed: string[] | null | undefined,
) {
  const mode =
    readOnlyRole(role) || (allowed && !allowed.includes("workspace-write"))
      ? "read-only"
      : requested;

  if (allowed && !allowed.includes(mode)) {
    throw new Error(
      "Managed Codex policy does not allow the required workspace access.",
    );
  }

  return mode;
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

  const projectEnabled = layers.some(
    (layer) => layer.name.type === "project" && !layer.disabledReason,
  );

  if (projectEnabled && !options.project_config) {
    throw new Error(
      "Codex still applies project configuration. Check the project's trust settings.",
    );
  }

  if (options.integrations) checkRequestedIntegrations(layers);

  const approvalPolicy = managedApprovals(managed, state);

  const mode = effectiveMode(
    ctx.task.worker_profile,
    options.permission_profile,
    managed?.allowedSandboxModes,
  );

  const grant = mode === "read-only" ? "read" : "write";

  const fileSystem = {
    ":root": "deny",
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

  const configOverrides: Record<string, unknown> = {
    ...(effort && { model_reasoning_effort: effort }),
    permissions: {
      [state.permissions]: {
        filesystem: fileSystem,
        network: { enabled: false },
      },
    },
    features: scopedFeatures(features, managed),
    agents: { enabled: false },
    mcp_servers: scopedServers(config, options.integrations, {
      executable: state.executable,
      home: state.home,
      cwd,
      name: state.permissions,
      filesystem: fileSystem,
      trust: projectTrust(ctx.task.repository, cwd, options.project_config),
    }),
    notify: [],
    web_search: "disabled",
    skills: {
      config: [
        ...(config.skills?.config ?? []),
        ...disabledSkills(
          catalog,
          projectEnabled && options.project_config,
          options.integrations,
        ),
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
    approvalPolicy,
    mode,
    child: false,
    model,
    effort,
  };
}
