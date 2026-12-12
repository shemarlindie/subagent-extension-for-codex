import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** This extension's Claude Code plugin, as `enabledPlugins` keys name it. */
const extensionPlugin = "subagent-platform";

/** The user, project and local settings files a worker with settings files loads. */
function settingsFiles(workspace: string, env: NodeJS.ProcessEnv) {
  const config = env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");

  return [
    join(config, "settings.json"),
    join(workspace, ".claude", "settings.json"),
    join(workspace, ".claude", "settings.local.json"),
  ];
}

/**
 * Turns off this extension's Claude Code plugin in a worker, for each
 * marketplace the worker's settings files enable it from. A worker would
 * otherwise start the plugin's server and get the parent's tools and skill.
 */
export async function extensionPluginOff(
  workspace: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, false>> {
  const keys = new Set<string>();

  for (const path of settingsFiles(workspace, env)) {
    try {
      const { enabledPlugins } = JSON.parse(await readFile(path, "utf8"));

      for (const key of Object.keys(enabledPlugins ?? {})) {
        if (key.startsWith(`${extensionPlugin}@`)) keys.add(key);
      }
    } catch {
      // Claude Code enables nothing from a missing or unreadable file.
    }
  }

  return Object.fromEntries([...keys].map((key) => [key, false]));
}
