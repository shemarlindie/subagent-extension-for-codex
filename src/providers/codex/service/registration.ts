import { join } from "node:path";

import type { CheckOptions } from "../../../core/service/features/providers/installation-check.ts";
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
import { codexFolderTrust } from "./configuration/folder-trust.ts";
import { launchSettings } from "./configuration/launch-settings.ts";
import { projectTrust } from "./configuration/project-trust.ts";
import { codexTaskPolicy } from "./configuration/task-policy.ts";
import { CodexPlanUsage } from "./reporting/plan-usage.ts";
import { nativeInput } from "./runtime/input.ts";
import { CodexProvider } from "./runtime/provider.ts";

export const codexRegistration = {
  id: codexDefinition.id,
  create(_store, data) {
    const socketRoot = join(data, "codex-workers");
    const discovery = new CodexDiscovery(socketRoot);

    const provider = new CodexProvider({
      socketRoot,
      request: nativeInput,
      fullEvents: setting("FULL_EVENTS") === "1",
      taskPolicy: codexTaskPolicy,
      capabilities: {
        interrupt: true,
        session_continue: true,
        session_state_portable: false,
        interactive_input: true,
        worktree: true,
        cost_budget: false,
        runtime_budget: true,
        token_budget: false,
        subagents: true,
        parallel_subagents: true,
        dynamic_subagents: false,
        slash_commands: true,
      },
      sessionLaunch: () => discovery.localLaunch(),
      async settings(task, retryFailed) {
        const cwd = task.workspace ?? task.repository;
        const { readiness, home } = await discovery.read({ retryFailed }, cwd);
        const path = readiness.details.executable;

        if (!readiness.ready || !path || !home) {
          throw new Error(readiness.message);
        }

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
      planUsage: new CodexPlanUsage(() => discovery.rateLimits()),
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
      about: (refresh: boolean) => discovery.about(refresh),
    });
  },
} satisfies ProviderRegistration;
