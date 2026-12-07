import { constants } from "node:fs";
import { join, resolve } from "node:path";

import compareVersions from "semver/functions/compare.js";

import type {
  ProviderAbout,
  ProviderUpgradeInfo,
} from "../../../shared/about/types.ts";
import type { ProviderMetadata } from "../../../shared/providers/metadata.ts";
import type { ProviderReadiness } from "../../../shared/providers/types.ts";
import { logEvent } from "../../platform/logging/logger.ts";
import { isFile, shellQuote } from "./executable-path.ts";

/** What a provider supplies for its Settings → About entry. */
export interface AboutSource {
  id: string;
  metadata: Required<Pick<ProviderMetadata, "displayName" | "cliName">>;
  /** CLI release About recommends. */
  recommended: string;
  updateUrl: string;
  /** Receives the selected executable only when readiness read its version. */
  upgrade(selected: string | undefined): Promise<ProviderUpgradeInfo>;
}

/** Build a provider's About entry and log each user-requested recheck. */
export async function providerAbout(
  source: AboutSource,
  readiness: ProviderReadiness,
  refresh: boolean,
): Promise<ProviderAbout> {
  const { version, executable, problem } = readiness.details;
  const upgrade = await source.upgrade(version ? executable : undefined);

  if (refresh) {
    logEvent("info", `about.${source.id}_rechecked`, {
      ready: readiness.ready,
      problem,
      version,
      executable,
      installation: upgrade.installation,
    });
  }

  return {
    displayName: source.metadata.displayName,
    cliName: source.metadata.cliName,
    readiness,
    upgrade,
    updateUrl: source.updateUrl,
    recommended: version
      ? {
          version: source.recommended,
          behind: compareVersions(version, source.recommended) < 0,
        }
      : undefined,
  };
}

const unidentified = {
  installation: "Unidentified",
  note: "Use the installer or package manager that provided this executable.",
};

/** Note for a command that updates the worker's installation. */
export const runAfterTurns =
  "Run in a terminal after delegated turns finish, then recheck.";

/** Note for an installation the worker reaches through another path. */
export const pinnedLauncher =
  "The worker runs a custom launcher or a version-specific path, which an upgrade may leave on the old version. Point the service at the installer's launcher, then restart it.";

/**
 * Upgrade guidance for the selected executable. Inspects local paths only and
 * never invokes a package manager or an updater.
 *
 * `locate` repeats the worker's executable lookup. `identify` receives the
 * selected path and the launcher that lookup used, and returns guidance for a
 * known installation.
 */
export async function upgradeInfo(
  selected: string | undefined,
  locate: () => Promise<{ path: string; launcher: string } | undefined>,
  identify: (
    selected: string,
    launcher: string,
  ) => Promise<ProviderUpgradeInfo | undefined>,
): Promise<ProviderUpgradeInfo> {
  if (!selected) {
    return {
      ...unidentified,
      note: "Fix the CLI readiness issue, then recheck to identify its installation.",
    };
  }

  const found = await locate();

  if (found?.path !== selected) {
    return {
      ...unidentified,
      note: "The executable changed while checking. Recheck its version before choosing an upgrade command.",
    };
  }

  return (await identify(selected, found.launcher)) ?? unidentified;
}

/**
 * Guidance for a Homebrew cask, or undefined when `selected` is not one of
 * `casks` (cask name to installation label). The command uses the cask's own
 * prefix and only when the worker runs that prefix's `bin/<cli>` launcher.
 */
export async function homebrewCask(
  selected: string,
  launcher: string,
  cli: string,
  casks: Record<string, string>,
): Promise<ProviderUpgradeInfo | undefined> {
  const [, prefix, cask] =
    /^(.*)\/Caskroom\/([^/]+)\/[^/]+\//.exec(selected) ?? [];

  const installation =
    cask && Object.hasOwn(casks, cask) ? casks[cask] : undefined;

  if (prefix === undefined || installation === undefined) return undefined;

  const manager = join(prefix, "bin", "brew");

  if (resolve(launcher) !== join(prefix, "bin", cli)) {
    return { installation, note: pinnedLauncher };
  }

  if (!(await isFile(manager, constants.X_OK))) {
    return {
      installation,
      note: "The matching Homebrew executable is unavailable. Restore Homebrew for this prefix, or follow the update instructions.",
    };
  }

  return {
    installation,
    command: `${shellQuote(manager)} upgrade --cask ${cask}`,
    note: runAfterTurns,
  };
}
