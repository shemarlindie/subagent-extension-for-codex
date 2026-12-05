import { z } from "zod";

import type { Task } from "../../../../core/shared/tasks/model.ts";
import { loadProjectSettings, storedOptions } from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { configLayer, integrationConfig } from "./integrations.ts";
import { trustedSkillProject } from "./project-trust.ts";

const configRead = z.object({
  config: integrationConfig,
  layers: z.array(configLayer),
});

const skill = z.object({
  name: z.string(),
  path: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  scope: z.string(),
  pluginId: z.string().nullish(),
});

export type WorkspaceSkill = z.infer<typeof skill>;

const catalogue = z.object({
  data: z.array(z.object({ cwd: z.string(), skills: z.array(skill) })),
});

/** Resolve skills and thread overrides from the same workspace and native configuration. */
export async function readWorkspaceSkills(client: AppServerClient, task: Task) {
  const cwd = task.workspace ?? task.repository;
  const options = storedOptions.parse(task.provider_options?.codex);

  const loadProject = loadProjectSettings(options, task.turn);

  const [{ config, layers }, { data }] = await Promise.all([
    client
      .request("config/read", { cwd, includeLayers: true })
      .then((value) => configRead.parse(value)),
    client
      .request("skills/list", { cwds: [cwd], forceReload: true })
      .then((value) => catalogue.parse(value)),
  ]);

  const projectLayers = layers.filter((layer) => layer.name.type === "project");

  if (!loadProject && projectLayers.some((layer) => !layer.disabledReason)) {
    throw new Error(
      "Codex still applies project configuration. Check the project's trust settings.",
    );
  }

  const project =
    loadProject &&
    (await trustedSkillProject(cwd, projectLayers, config.projects));

  const overrides = [...(config.skills?.config ?? [])];
  const available: WorkspaceSkill[] = [];

  const row = data.find((entry) => entry.cwd === cwd);

  if (!row) {
    throw new Error("Codex did not return skills for the task workspace.");
  }

  for (const entry of row.skills) {
    if (!entry.enabled) continue;

    if (
      (entry.scope === "repo" && !project) ||
      (entry.scope === "user" && !options.integrations) ||
      (entry.pluginId &&
        (!options.integrations ||
          entry.pluginId.split("@")[0] === "subagent-extension-for-codex"))
    ) {
      overrides.push({ path: entry.path, enabled: false });
    } else if (
      !overrides.some((rule) => rule.path === entry.path && !rule.enabled)
    ) {
      available.push(entry);
    }
  }

  return { config, overrides, available, options };
}
