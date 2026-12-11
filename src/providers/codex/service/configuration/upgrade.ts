import { join } from "node:path";

import {
  homebrewCask,
  runAfterTurns,
  upgradeInfo,
} from "../../../../core/service/features/providers/about.ts";
import { executableOnPath } from "../../../../core/service/features/providers/executable-path.ts";
import type { ProviderUpgradeInfo } from "../../../../core/shared/about/types.ts";
import { shellQuote } from "../../../../core/shared/text.ts";

/** Offer a command only when it updates the worker's own installation. */
export function codexUpgradeInfo(
  selected: string | undefined,
  env = process.env,
  platform = process.platform,
): Promise<ProviderUpgradeInfo> {
  return upgradeInfo(
    selected,
    () => executableOnPath("codex", env, platform),
    async (path, launcher) => {
      const cask = await homebrewCask(path, launcher, "codex", {
        codex: "Homebrew",
      });

      if (cask) return cask;

      // npm links a global package's launcher into the prefix's bin directory.
      const prefix =
        /^(.*)\/lib\/node_modules\/@openai\/codex\/bin\/codex\.js$/.exec(
          path,
        )?.[1];

      if (prefix !== undefined && launcher === join(prefix, "bin", "codex")) {
        return {
          installation: "npm (global)",
          command: `npm install --global --prefix ${shellQuote(prefix)} @openai/codex@latest`,
          note: runAfterTurns,
        };
      }

      if (path.includes("/node_modules/@openai/codex/")) {
        return {
          installation: "Node package",
          note: "This package may belong to a project or another package manager. Update it where it was installed.",
        };
      }

      return undefined;
    },
  );
}
