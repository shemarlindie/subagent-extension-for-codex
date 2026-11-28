import compareVersions from "semver/functions/compare.js";

import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import type { ProviderReadiness } from "../../../../core/shared/providers/types.ts";
import { claudeMetadata } from "../../shared/metadata.ts";
import { claudeCliSupport } from "./executable.ts";
import { claudeUpgradeInfo } from "./upgrade.ts";

export async function claudeAbout(
  readiness: ProviderReadiness,
  refresh: boolean,
) {
  const { version, executable, problem } = readiness.details;
  const upgrade = await claudeUpgradeInfo(version ? executable : undefined);

  if (refresh) {
    logEvent("info", "about.claude_rechecked", {
      ready: readiness.ready,
      problem,
      version,
      executable,
      installation: upgrade.installation,
    });
  }

  return {
    displayName: claudeMetadata.displayName,
    cliName: claudeMetadata.cliName,
    readiness,
    upgrade,
    updateUrl: "https://code.claude.com/docs/en/setup#update-claude-code",
    recommended: version
      ? {
          version: claudeCliSupport.paired,
          behind: compareVersions(version, claudeCliSupport.paired) < 0,
        }
      : undefined,
  };
}
