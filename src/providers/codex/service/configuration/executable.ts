import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, lstat, realpath, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

import parseVersion from "semver/functions/parse.js";

import {
  fileIdentity,
  InstallationCheck,
  type CheckOptions,
} from "../../../../core/service/features/providers/installation-check.ts";
import type { ProviderReadiness } from "../../../../core/shared/providers/types.ts";
import { launchSettings } from "./launch-settings.ts";

export const minimum = "0.172.0";
const execute = promisify(execFile);

/** Linux worker launches need a checked system bubblewrap. */
export function usesLinuxSandbox(platform: string | undefined) {
  return platform?.startsWith("linux ") ?? false;
}

async function executable(env: NodeJS.ProcessEnv) {
  for (const directory of (env.PATH ?? "")
    .split(delimiter)
    .filter(isAbsolute)) {
    const path = join(directory, "codex");

    try {
      await access(path, constants.X_OK);
      if ((await stat(path)).isFile()) return await realpath(path);
    } catch {
      // Continue the PATH search.
    }
  }

  throw new Error(
    `Install Codex CLI ${minimum} or later on the service's PATH, then recheck.`,
  );
}

async function installedVersion(path: string, env: NodeJS.ProcessEnv) {
  const stdout = await execute(path, ["--version"], {
    env,
    timeout: 3000,
    maxBuffer: 4096,
  }).then(
    (result) => result.stdout,
    () => "",
  );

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

    if (
      await stat(join(candidate, "package.json")).then(
        (file) => file.isFile(),
        () => false,
      )
    ) {
      root = candidate;
      break;
    }
  }

  const cpu = arch === "x64" ? "x86_64" : "aarch64";

  const target =
    platform === "darwin" ? `${cpu}-apple-darwin` : `${cpu}-unknown-linux-musl`;

  return join(root, "vendor", target, "bin", "codex");
}

/** Codex adds its bundled ripgrep to the shell PATH for both npm and standalone packages. */
export async function runtimeReads(path: string) {
  const bin = dirname(await realpath(await nativeExecutable(path)));
  const reads: Record<string, "read"> = { [bin]: "read" };
  const rg = join(bin, "..", "codex-path", "rg");

  if (
    basename(bin) === "bin" &&
    (await lstat(rg).catch(() => undefined))?.isFile()
  ) {
    reads[rg] = "read";
  }

  return reads;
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
  private cache = new InstallationCheck<ProviderReadiness>();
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

      const path = await executable(this.env);
      details.executable = path;

      const identity = await installationIdentity(
        path,
        this.platform,
        this.arch,
      );

      return await this.cache.get(
        identity,
        options,
        async () => {
          const installed = await installedVersion(
            path,
            launchSettings(path, this.env).env,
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
        (status) => !status.ready && !status.details.version,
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
