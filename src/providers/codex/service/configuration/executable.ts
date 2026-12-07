import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import parseVersion from "semver/functions/parse.js";

import {
  CachedRead,
  type CheckOptions,
} from "../../../../core/service/features/providers/cached-read.ts";
import {
  executableOnPath,
  fileIdentity,
  isFile,
  versionOutput,
} from "../../../../core/service/features/providers/executable-path.ts";
import { workerEnvironment } from "../../../../core/service/platform/service/environment.ts";
import type { ProviderReadiness } from "../../../../core/shared/providers/types.ts";

/** Oldest CLI release the worker accepts. */
export const minimum = "0.172.0";

/** Latest CLI release that passed live qualification. About recommends it. */
export const qualified = "0.172.0";

async function installedVersion(path: string, env: NodeJS.ProcessEnv) {
  const stdout = await versionOutput(path, 3000, env).catch(() => "");

  return parseVersion(/^codex-cli (\S+)$/.exec(stdout.trim())?.[1] ?? "");
}

/** Resolve the native worker behind npm’s launcher or a standalone installation. */
async function nativeExecutable(
  path: string,
  platform = process.platform,
  arch: string = process.arch,
) {
  if (!path.endsWith("/@openai/codex/bin/codex.js")) return path;

  let root = dirname(dirname(path));

  const name = `@openai/codex-${platform}-${arch}`;

  // Node caches resolved module paths in this service. The launcher starts fresh
  // and follows package-manager symlinks again after an upgrade.
  for (const directory of createRequire(path).resolve.paths(name) ?? []) {
    const candidate = join(directory, name);

    if (await isFile(join(candidate, "package.json"))) {
      root = candidate;
      break;
    }
  }

  const cpu = arch === "x64" ? "x86_64" : "aarch64";

  const target =
    platform === "darwin" ? `${cpu}-apple-darwin` : `${cpu}-unknown-linux-musl`;

  return join(root, "vendor", target, "bin", "codex");
}

/** An npm upgrade can replace the native package while retaining its launcher. */
async function installationIdentity(
  path: string,
  platform: NodeJS.Platform,
  arch: string,
) {
  const launcher = await fileIdentity(path);
  const binary = await nativeExecutable(path, platform, arch);
  if (binary === path) return launcher;

  return launcher + "\0" + (await fileIdentity(binary).catch(() => "missing"));
}

export class CodexCli {
  private cache = CachedRead.installation<ProviderReadiness>(
    (status) => !status.ready && !status.details.version,
  );

  constructor(
    private env: NodeJS.ProcessEnv,
    private platform: NodeJS.Platform,
    private arch: string,
  ) {}

  async status(options: CheckOptions) {
    const details: Record<string, string> = {
      minimum_version: minimum,
      platform: `${this.platform} ${this.arch}`,
    };

    try {
      if (
        !["darwin", "linux"].includes(this.platform) ||
        !["arm64", "x64"].includes(this.arch)
      ) {
        throw new Error(
          "Codex worker checks cover arm64 and x64 macOS and Linux.",
        );
      }

      const found = await executableOnPath("codex", this.env, this.platform);

      if (!found) {
        throw new Error(
          `Install Codex CLI ${minimum} or later on the service's PATH, then recheck.`,
        );
      }

      const { path } = found;
      details.executable = path;

      const identity = await installationIdentity(
        path,
        this.platform,
        this.arch,
      );

      return await this.cache.get(
        async () => {
          const installed = await installedVersion(
            path,
            workerEnvironment(this.env),
          );

          if (!installed) {
            return {
              ready: false,
              details,
              message: `Could not read the Codex CLI version. Check codex --version or reinstall Codex CLI ${minimum} or later, then recheck.`,
            };
          }

          details.version = installed.raw;

          if (installed.compare(minimum) < 0) {
            details.problem = "too_old";

            return {
              ready: false,
              details,
              message: `Codex CLI ${installed.raw} is too old. Install ${minimum} or later, then recheck.`,
            };
          }

          return { ready: true, details };
        },
        options,
        [identity],
      );
    } catch (error) {
      return {
        ready: false,
        details,
        message:
          error instanceof Error
            ? error.message
            : "Codex installation unavailable.",
      };
    }
  }
}
