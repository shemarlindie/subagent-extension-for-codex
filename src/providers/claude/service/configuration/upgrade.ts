import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
  homebrewCask,
  pinnedLauncher,
  runAfterTurns,
  upgradeInfo,
} from "../../../../core/service/features/providers/about.ts";
import { shellQuote } from "../../../../core/service/features/providers/executable-path.ts";
import type { ProviderUpgradeInfo } from "../../../../core/shared/about/types.ts";
import { locateClaudeCli, type ClaudeCliEnvironment } from "./executable.ts";

/** Offer a command only when it updates the worker's own installation. */
export function claudeUpgradeInfo(
  selected: string | undefined,
  environment: ClaudeCliEnvironment = {
    env: process.env,
    platform: process.platform,
  },
  home = homedir(),
): Promise<ProviderUpgradeInfo> {
  return upgradeInfo(
    selected,
    async () => {
      const located = await locateClaudeCli(environment);

      return "path" in located ? located : undefined;
    },
    async (path, launcher) => {
      // Commands use POSIX shell syntax.
      if (environment.platform === "win32") return undefined;

      const cask = await homebrewCask(path, launcher, "claude", {
        "claude-code": "Homebrew (stable)",
        "claude-code@latest": "Homebrew (latest)",
      });

      if (cask) return cask;

      const versions = join(home, ".local", "share", "claude", "versions");
      const native = join(home, ".local", "bin", "claude");

      if (
        dirname(path) === versions &&
        /^\d+\.\d+\.\d+$/.test(path.slice(versions.length + 1))
      ) {
        if (resolve(launcher) !== native) {
          return { installation: "Native installer", note: pinnedLauncher };
        }

        return {
          installation: "Native installer",
          command: `${shellQuote(native)} update`,
          note: `${runAfterTurns} Claude's updater follows its configured release channel and policy.`,
        };
      }

      if (
        /\/node_modules\/@anthropic-ai\/claude-code(?:-[^/]+)?\//.test(path)
      ) {
        return {
          installation: "Node package",
          note: "This package may belong to a project or another package manager. Update it where it was installed, keeping its release channel.",
        };
      }

      return undefined;
    },
  );
}
