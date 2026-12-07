import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { providerAbout } from "../../../core/service/features/providers/about.ts";
import type { CheckOptions } from "../../../core/service/features/providers/cached-read.ts";
import type { ProviderRegistration } from "../../../core/service/features/providers/registration.ts";
import { setting } from "../../../core/service/platform/service/environment.ts";
import type { SettingsValues } from "../../../core/shared/settings/settings-schema.ts";
import { codexDefinition } from "../shared/definition.ts";
import {
  codexSettings,
  loadProjectSettings,
  storedOptions,
} from "../shared/settings.ts";
import { CodexDiscovery } from "./configuration/discovery.ts";
import { qualified } from "./configuration/executable.ts";
import { codexFolderTrust } from "./configuration/folder-trust.ts";
import { launchSettings } from "./configuration/launch-settings.ts";
import { projectTrust } from "./configuration/project-trust.ts";
import { codexUpgradeInfo } from "./configuration/upgrade.ts";
import { CodexProvider } from "./runtime/provider.ts";

export const codexRegistration = {
  id: codexDefinition.id,
  create(_store, data) {
    const serviceFolder = join(data, "codex-workers");
    mkdirSync(serviceFolder, { recursive: true, mode: 0o700 });
    const discovery = new CodexDiscovery(serviceFolder);

    const provider = new CodexProvider({
      serviceFolder,
      fullEvents: setting("FULL_EVENTS") === "1",
      sessionLaunch: () => discovery.localLaunch(),
      async settings(task, retryFailed) {
        const cwd = task.workspace ?? task.repository;
        const { path, home } = await discovery.ready({ retryFailed }, cwd);
        const options = storedOptions.parse(task.provider_options?.codex);

        const launch = launchSettings(path, process.env, options.integrations);

        const projectConfig = loadProjectSettings(options, task.turn);
        launch.args.push(...projectTrust(task.repository, cwd, projectConfig));

        const model =
          task.model && task.model !== "default"
            ? task.model
            : (await discovery.models(false, cwd, projectConfig)).find(
                (choice) => choice.value === "default",
              )?.resolvedModel;

        if (!model) throw new Error("Choose a Codex model in task settings.");

        return {
          ...launch,
          discoveryHome: home,
          model,
        };
      },
    });

    return Object.assign(provider, {
      metadata: codexDefinition.metadata,
      folderTrust: codexFolderTrust((read, cwd) =>
        discovery.withConfigClient(read, cwd),
      ),
      planUsage: discovery.planUsage,
      readiness: async (options?: CheckOptions, repository?: string) =>
        (await discovery.read(options, repository)).readiness,
      policy: async (_settings?: SettingsValues, repository?: string) =>
        (await discovery.read({}, repository)).policy,
      models: (
        settings?: SettingsValues,
        repository?: string,
        refresh?: boolean,
      ) =>
        discovery.models(
          refresh,
          repository,
          codexSettings.parse(settings?.providers.codex).project_config,
        ),
      about: async (refresh: boolean) =>
        providerAbout(
          {
            id: codexDefinition.id,
            metadata: codexDefinition.metadata,
            recommended: qualified,
            updateUrl:
              "https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-codex-update",
            upgrade: codexUpgradeInfo,
          },
          (await discovery.read({ refresh })).readiness,
          refresh,
        ),
    });
  },
} satisfies ProviderRegistration;
