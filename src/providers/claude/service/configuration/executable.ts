import { realpath } from "node:fs/promises";
import { isAbsolute, join, win32 } from "node:path";

import compareVersions from "semver/functions/compare.js";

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
import { setting } from "../../../../core/service/platform/service/environment.ts";
import type { ProviderReadiness } from "../../../../core/shared/providers/types.ts";

/**
 * Supported minimum Claude Code release and bundled Agent SDK version.
 * `paired` is the SDK's own `claudeCodeVersion`. Newer CLI releases are
 * accepted without an upper bound.
 */
export const claudeCliSupport = {
  sdk: "0.3.332",
  minimum: "2.1.324",
  paired: "2.1.332",
} as const;

/** Names an explicit Claude Code executable, which replaces the PATH lookup. */
export const claudePathVariable = "SUBAGENT_PLATFORM_CLAUDE_PATH";

const supportedRange = `${claudeCliSupport.minimum}+`;
const setupDocs = "https://code.claude.com/docs/en/setup";
const VERSION_TIMEOUT_MS = 10_000;

type ClaudeCliProblem =
  "missing" | "invalid_override" | "unlaunchable" | "unrecognized" | "too_old";

/** Where the service looks for Claude Code. */
export type ClaudeCliEnvironment = {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
};

type Located =
  | { path: string; launcher: string }
  | {
      problem: "missing" | "invalid_override";
      message: string;
    };

const failure = (
  problem: ClaudeCliProblem,
  message: string,
  facts: Record<string, string> = {},
): ProviderReadiness => ({
  ready: false,
  message,
  details: { problem, ...facts, supported_versions: supportedRange },
});

/**
 * The executable a PATH directory provides. npm on Windows installs
 * `claude.cmd`, `claude.ps1` and `claude` launchers that run the package's
 * `bin/claude.exe`; that binary runs without a shell.
 */
async function windowsLauncher(directory: string) {
  const native = join(directory, "claude.exe");
  if (await isFile(native)) return native;

  for (const launcher of ["claude.cmd", "claude.ps1", "claude"]) {
    if (!(await isFile(join(directory, launcher)))) continue;

    const target = join(
      directory,
      "node_modules",
      "@anthropic-ai",
      "claude-code",
      "bin",
      "claude.exe",
    );

    if (await isFile(target)) return target;
  }

  return undefined;
}

/**
 * The Claude Code executable to run: the override when set, otherwise the
 * first `claude` on the service's own PATH, resolved through symlinks. No
 * shell runs, so aliases and interactive shell init don't apply.
 */
export async function locateClaudeCli(
  environment: ClaudeCliEnvironment,
): Promise<Located> {
  const override = setting("CLAUDE_PATH", environment.env);

  const absolute = (path: string) =>
    environment.platform === "win32"
      ? win32.isAbsolute(path)
      : isAbsolute(path);

  if (override) {
    if (!absolute(override)) {
      return {
        problem: "invalid_override",
        message: `${claudePathVariable} must be an absolute path to the Claude Code executable; it is "${override}".`,
      };
    }

    try {
      return { path: await realpath(override), launcher: override };
    } catch {
      return {
        problem: "invalid_override",
        message: `${claudePathVariable} points to ${override}, which does not exist. Fix or unset it; the service does not fall back to PATH while it is set.`,
      };
    }
  }

  const found = await executableOnPath(
    "claude",
    environment.env,
    environment.platform,
    windowsLauncher,
  );

  if (found) return found;

  return {
    problem: "missing",
    message: `Claude Code was not found on the service's PATH. Install a supported version (${supportedRange}) from ${setupDocs}: the stable channel is the Homebrew claude-code cask or npm's @anthropic-ai/claude-code@stable. Or set ${claudePathVariable} to its absolute path.`,
  };
}

/** A strict `X.Y.Z (Claude Code)` version line; prereleases don't match. */
export function parseClaudeVersion(output: string) {
  return /^(\d+\.\d+\.\d+) \(Claude Code\)$/.exec(output.trim())?.[1];
}

/** Explains why `--version` could not run: a timeout, or the error it raised. */
function unlaunchableReason(error: unknown, timeout: number) {
  if ((error as { killed?: boolean }).killed) {
    return `\`--version\` did not finish within ${timeout / 1000} seconds`;
  }

  return error instanceof Error ? error.message : String(error);
}

/** Runs `--version` and checks the release against the supported range. */
export async function validateClaudeCli(
  path: string,
  timeout = VERSION_TIMEOUT_MS,
): Promise<ProviderReadiness> {
  let output: string;

  try {
    output = await versionOutput(path, timeout);
  } catch (error) {
    const reason = unlaunchableReason(error, timeout);

    return failure(
      "unlaunchable",
      `Claude Code at ${path} could not be run: ${reason}. Reinstall it from ${setupDocs}, or set ${claudePathVariable} to a working copy.`,
      { executable: path },
    );
  }

  const version = parseClaudeVersion(output);

  if (!version) {
    return failure(
      "unrecognized",
      `${path} --version printed "${output.trim().slice(0, 200)}", not a Claude Code release version. Install a supported release (${supportedRange}); prereleases aren't supported.`,
      { executable: path },
    );
  }

  if (compareVersions(version, claudeCliSupport.minimum) < 0) {
    return failure(
      "too_old",
      `Claude Code ${version} at ${path} is older than the supported ${supportedRange}. Update it using its original installer (see ${setupDocs}), or set ${claudePathVariable} to a supported copy.`,
      { executable: path, version },
    );
  }

  return {
    ready: true,
    details: { executable: path, version, supported_versions: supportedRange },
  };
}

/**
 * The installed Claude Code CLI, validated before each new session. The
 * result is reused while the resolved file is unchanged; an update
 * that replaces the binary is validated again. Running sessions keep their
 * subprocess.
 */
export class ClaudeCli {
  private cache = CachedRead.installation<ProviderReadiness>(
    (status) => !status.ready && status.details.problem !== "too_old",
  );

  constructor(
    private environment: () => ClaudeCliEnvironment = () => ({
      env: process.env,
      platform: process.platform,
    }),
    private validate: (
      path: string,
    ) => Promise<ProviderReadiness> = validateClaudeCli,
  ) {}

  async status(options: CheckOptions = {}): Promise<ProviderReadiness> {
    const located = await locateClaudeCli(this.environment());

    if (!("path" in located)) {
      return failure(located.problem, located.message);
    }

    let identity: string;

    try {
      identity = await fileIdentity(located.path);
    } catch (error) {
      return failure(
        "unlaunchable",
        `Claude Code at ${located.path} could not be read: ${error instanceof Error ? error.message : String(error)}.`,
        { executable: located.path },
      );
    }

    return this.cache.get(() => this.validate(located.path), options, [
      identity,
    ]);
  }

  /** The validated executable's path; throws the readiness message when unsupported. */
  async executable(options: CheckOptions = {}): Promise<string> {
    const status = await this.status(options);
    const path = status.details.executable;
    if (!status.ready || !path) throw new Error(status.message);

    return path;
  }
}
