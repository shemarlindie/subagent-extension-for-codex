import { constants } from "node:fs";
import { join } from "node:path";

import {
  executableOnPath,
  isFile,
  shellQuote,
} from "../../../../core/service/features/providers/executable-path.ts";
import type { ProviderUpgradeInfo } from "../../../../core/shared/about/types.ts";

/**
 * Offer a command only when it updates the worker's own installation. Inspect
 * local paths only. Never invoke a package manager or an updater.
 */
export async function codexUpgradeInfo(
  selected: string | undefined,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<ProviderUpgradeInfo> {
  const unknown = {
    installation: "Unidentified",
    note: "Use the installer or package manager that provided this executable.",
  };

  if (!selected) {
    return {
      ...unknown,
      note: "Fix the CLI readiness issue, then recheck to identify its installation.",
    };
  }

  // The launcher on PATH shows which prefix the worker runs from.
  const found = await executableOnPath("codex", env, platform);

  if (found?.path !== selected) {
    return {
      ...unknown,
      note: "The executable changed while checking. Recheck its version before choosing an upgrade command.",
    };
  }

  const run = "Run in a terminal after delegated turns finish, then recheck.";

  const brew = /^(.*)\/Caskroom\/codex\/[^/]+\//.exec(selected)?.[1];

  if (brew !== undefined) {
    const installation = "Homebrew";
    const manager = join(brew, "bin", "brew");

    if (found.launcher !== join(brew, "bin", "codex")) {
      return {
        installation,
        note: "The worker runs a version-specific path, which an upgrade leaves on the old version. Put the Homebrew prefix's bin directory on the service's PATH, then upgrade the cask.",
      };
    }

    if (!(await isFile(manager, constants.X_OK))) {
      return {
        installation,
        note: "The matching Homebrew executable is unavailable. Restore Homebrew for this prefix, or follow the update instructions.",
      };
    }

    return {
      installation,
      command: `${shellQuote(manager)} upgrade --cask codex`,
      note: run,
    };
  }

  // npm links a global package's launcher into the prefix's bin directory.
  const prefix =
    /^(.*)\/lib\/node_modules\/@openai\/codex\/bin\/codex\.js$/.exec(
      selected,
    )?.[1];

  if (prefix !== undefined && found.launcher === join(prefix, "bin", "codex")) {
    return {
      installation: "npm (global)",
      command: `npm install --global --prefix ${shellQuote(prefix)} @openai/codex@latest`,
      note: run,
    };
  }

  if (selected.includes("/node_modules/@openai/codex/")) {
    return {
      installation: "Node package",
      note: "This package may belong to a project or another package manager. Update it where it was installed.",
    };
  }

  return unknown;
}
