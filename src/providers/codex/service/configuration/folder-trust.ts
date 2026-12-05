import { z } from "zod";

import type { ProviderFolderTrust } from "../../../../core/service/features/providers/folder-trust.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import type {
  FolderDecision,
  FolderTrust,
} from "../../../../core/shared/projects/folder-trust.ts";
import { codexSettings, storedOptions } from "../../shared/settings.ts";
import type { AppServerClient } from "../runtime/app-server-client.ts";
import { configLayer, integrationConfig } from "./integrations.ts";
import { folderDecisionSource } from "./project-trust.ts";

const response = z.object({
  layers: z.array(
    configLayer.extend({
      version: z.string(),
      config: z.record(z.string(), z.unknown()),
    }),
  ),
});

async function read(
  client: Pick<AppServerClient, "request">,
  repository: string,
): Promise<FolderTrust> {
  const { layers } = response.parse(
    await client.request("config/read", {
      cwd: repository,
      includeLayers: true,
    }),
  );

  const user = layers.find((layer) => layer.name.type === "user");

  if (!user) {
    throw new Error(
      "Codex did not return the user configuration version. Retry the trust check.",
    );
  }

  // Project files cannot supply their own trust decisions. Native layers arrive highest priority first.
  const projects = Object.assign(
    {},
    ...layers
      .filter((layer) => layer.name.type !== "project" && !layer.disabledReason)
      .reverse()
      .map((layer) =>
        integrationConfig.shape.projects.parse(layer.config.projects),
      ),
  );

  const decision = await folderDecisionSource(repository, projects);
  const projectLayers = layers.filter((layer) => layer.name.type === "project");

  const enabled =
    projectLayers.length > 0 &&
    projectLayers.every((layer) => !layer.disabledReason);

  let effective = decision?.choice ?? null;
  if (enabled) effective = "trusted";
  else if (projectLayers.length && decision) effective = "untrusted";

  return {
    repository,
    effective,
    source: decision?.source,
    version: user.version,
  };
}

type TrustChange = Omit<FolderDecision, "version"> & { version?: string };

async function write(
  client: Pick<AppServerClient, "request">,
  decision: TrustChange,
  check: () => void,
) {
  const { repository, version, choice } = decision;
  const current = await read(client, repository);

  if (version !== undefined && current.version !== version) {
    return {
      folder_trust: current,
      error:
        "Codex configuration changed. Review the current status and try again.",
    };
  }

  // A decision made in another session takes precedence over an earlier inline offer.
  if (version === undefined && current.effective) {
    return current.effective === "trusted"
      ? { folder_trust: current }
      : {
          folder_trust: current,
          error:
            "This folder is marked untrusted. Change its trust in Manage projects.",
        };
  }

  check();
  let failure: string | undefined;

  try {
    const result = z.object({ status: z.string() }).parse(
      await client.request("config/value/write", {
        keyPath: "projects." + JSON.stringify(repository) + ".trust_level",
        value: choice,
        mergeStrategy: "replace",
        expectedVersion: current.version,
      }),
    );

    if (result.status !== "ok") {
      failure = "Codex did not apply the requested trust.";
    }
  } catch (error) {
    failure =
      error instanceof Error
        ? error.message
        : "Codex could not save folder trust.";
  }

  const verified = await read(client, repository);

  if (verified.effective !== choice || verified.source !== repository) {
    failure ??=
      "The effective Codex trust differs from your choice. Review it and try again.";
  }

  return { folder_trust: verified, error: failure };
}

type WithClient = <T>(
  operation: (client: Pick<AppServerClient, "request">) => Promise<T>,
  cwd: string,
) => Promise<T>;

export function codexFolderTrust(connect: WithClient): ProviderFolderTrust {
  async function save(
    decision: TrustChange,
    check: () => void,
    workspace?: string,
  ) {
    const started = performance.now();
    let outcome = "failed";

    try {
      const result = await connect(async (client) => {
        const result = await write(client, decision, check);

        if (
          !result.error &&
          workspace &&
          workspace !== decision.repository &&
          (await read(client, workspace)).effective !== "trusted"
        ) {
          return {
            ...result,
            error:
              "The project is trusted, but this task's worktree is not. Project settings are still off for this task.",
          };
        }

        return result;
      }, workspace ?? decision.repository);

      outcome = result.error ? "needs_review" : "verified";

      return result;
    } finally {
      logEvent(
        outcome === "verified" ? "info" : "warn",
        decision.version === undefined
          ? "codex.task_folder_trust"
          : "codex.folder_trust_write",
        {
          choice: decision.choice,
          outcome,
          duration_ms: performance.now() - started,
        },
      );
    }
  }

  return {
    read: (repository) =>
      connect((client) => read(client, repository), repository),
    write: save,
    trustTask: (task, check) =>
      save(
        { repository: task.repository, choice: "trusted" },
        check,
        task.workspace,
      ),
    trustedOptions(task, providerSettings) {
      if (!codexSettings.parse(providerSettings).project_config) {
        throw new Error("Load project settings is off in Codex settings.");
      }

      return {
        codex: {
          ...task.provider_options?.codex,
          project_config: true,
          project_trust_from_turn: task.turn + 1,
        },
      };
    },
    async prepare(task, interaction, check) {
      const options = storedOptions.parse(task.provider_options?.codex);

      if (!options.project_config) {
        if (interaction && interaction !== true) {
          throw new Error(
            "Load project settings was turned off. Start again to run with project settings disabled.",
          );
        }

        return;
      }

      const { repository } = task;
      let state: FolderTrust;

      if (interaction && interaction !== true) {
        if (repository !== interaction.repository) {
          throw new Error("The project changed. Reopen the trust prompt.");
        }

        const result = await this.write(interaction, check);
        if (result.error) return result;
        state = result.folder_trust;
      } else {
        state = await this.read(repository);
        if (interaction && !state.effective) return { folder_trust: state };
      }

      // A new task worktree may inherit a different choice from its main checkout.
      if (state.effective !== "trusted") {
        if (!interaction && state.effective === null) {
          task.folder_trust_pending = true;
        }

        task.provider_options = {
          codex: { ...options, project_config: false },
        };
      }

      return undefined;
    },
  };
}
