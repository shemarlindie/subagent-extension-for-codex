import { randomUUID } from "node:crypto";
import { join } from "node:path";

import type { CheckOptions } from "../../../core/service/features/providers/installation-check.ts";
import type { ProviderRegistration } from "../../../core/service/features/providers/registration.ts";
import { setting } from "../../../core/service/platform/service/environment.ts";
import type { SettingsValues } from "../../../core/shared/settings/settings-schema.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import { codexDefinition } from "../shared/definition.ts";
import { loadProjectSettings, storedOptions } from "../shared/settings.ts";
import { CodexDiscovery } from "./configuration/discovery.ts";
import { usesLinuxSandbox } from "./configuration/executable.ts";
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
      dataDirectory: data,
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
        const { readiness } = await discovery.read({ retryFailed });
        const path = readiness.details.executable;
        if (!readiness.ready || !path) throw new Error(readiness.message);
        const options = storedOptions.parse(task.provider_options?.codex);

        const launch = launchSettings(path, process.env, options.integrations);

        launch.args.push(
          ...projectTrust(
            task.repository,
            task.workspace ?? task.repository,
            loadProjectSettings(options, task.turn),
          ),
        );

        const model =
          task.model && task.model !== "default"
            ? task.model
            : (await discovery.models()).find(
                (choice) => choice.value === "default",
              )?.resolvedModel;

        if (!model) throw new Error("Choose a Codex model in task settings.");

        return {
          ...launch,
          isolatedServiceData:
            usesLinuxSandbox(readiness.details.platform) &&
            (options.permission_profile !== "full-access" ||
              readOnlyRole(task.worker_profile)),
          model,
          permissions: "delegated-" + randomUUID(),
        };
      },
    });

    return Object.assign(provider, {
      metadata: codexDefinition.metadata,
      folderTrust: codexFolderTrust((read) => discovery.withConfigClient(read)),
      planUsage: new CodexPlanUsage(() => discovery.rateLimits()),
      readiness: async (options?: CheckOptions) =>
        (await discovery.read(options)).readiness,
      policy: async () => (await discovery.read()).policy,
      models: (
        _settings?: SettingsValues,
        _repository?: string,
        refresh?: boolean,
      ) => discovery.models(refresh),
      about: (refresh: boolean) => discovery.about(refresh),
    });
  },
} satisfies ProviderRegistration;
