import { homedir } from "node:os";
import { join } from "node:path";

import type { LaunchSettings } from "../runtime/task-server.ts";

/** Worker processes inherit the local sign-in and a small environment independent of the parent host. */
export function launchSettings(
  path: string,
  env: NodeJS.ProcessEnv,
  integrations = false,
): LaunchSettings {
  return {
    executable: path,
    home: join(env.HOME ?? homedir(), ".codex"),
    env: Object.fromEntries(
      ["HOME", "PATH", "LANG", "TMPDIR", "USER", "LOGNAME"].flatMap((key) =>
        env[key] ? [[key, env[key]]] : [],
      ),
    ),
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
