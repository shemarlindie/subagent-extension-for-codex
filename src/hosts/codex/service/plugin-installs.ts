import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { z } from "zod";

import { executableOnPath } from "../../../core/service/features/providers/executable-path.ts";
import { logError } from "../../../core/service/platform/logging/logger.ts";
import { workerEnvironment } from "../../../core/service/platform/service/environment.ts";
import type { PluginInstallCheck } from "../../../core/shared/panel/plugin-installs.ts";
import { parentPlugins } from "../../../providers/codex/service/configuration/integrations.ts";

const execute = promisify(execFile);

const marketplace = "shemarlindie";

const pluginList = z.object({
  installed: z.array(z.object({ pluginId: z.string() })),
});

/** Reads `codex plugin list --json` output. Only installed entries count, enabled or not. */
export function pluginInstalls(output: unknown): PluginInstallCheck {
  const installed = new Set(
    pluginList.parse(output).installed.map((entry) => entry.pluginId),
  );

  return {
    duplicate: parentPlugins.every((name) =>
      installed.has(`${name}@${marketplace}`),
    ),
  };
}

/**
 * Asks the Codex CLI on the service's PATH, in its Codex home, whether both
 * plugin IDs are installed. Finds no duplicate when the check can't run.
 */
export async function checkPluginInstalls(
  env: NodeJS.ProcessEnv = process.env,
): Promise<PluginInstallCheck> {
  try {
    const found = await executableOnPath("codex", env, process.platform);
    if (!found) return { duplicate: false };

    const { stdout } = await execute(
      found.path,
      ["plugin", "list", "--marketplace", marketplace, "--json"],
      { env: workerEnvironment(env), timeout: 10_000 },
    );

    return pluginInstalls(JSON.parse(stdout));
  } catch (error) {
    logError("host.plugin_check_failed", error);

    return { duplicate: false };
  }
}
