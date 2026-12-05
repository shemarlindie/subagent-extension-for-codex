import { workerEnvironment } from "../../../../core/service/platform/service/environment.ts";
import type { LaunchSettings } from "../runtime/task-server.ts";

/** Use the native CLI environment for both discovery and task execution. */
export function launchSettings(
  path: string,
  env: NodeJS.ProcessEnv,
  integrations = false,
): LaunchSettings {
  return {
    executable: path,
    env: workerEnvironment(env),
    args: integrations
      ? []
      : [
          "--disable",
          "plugins",
          "--disable",
          "hooks",
          "--disable",
          "apps",
          "--disable",
          "remote_plugin",
          "-c",
          "features.connectors=false",
          "-c",
          "features.codex_hooks=false",
        ],
  };
}
