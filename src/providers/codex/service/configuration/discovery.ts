import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

import parseVersion from "semver/functions/parse.js";
import { z } from "zod";

import type {
  ProviderAbout,
  ProviderUpgradeInfo,
} from "../../../../core/shared/about/types.ts";
import type {
  ModelChoice,
  ProviderPolicy,
  ProviderReadiness,
} from "../../../../core/shared/providers/types.ts";
import { reasoningLevels } from "../../../../core/shared/tasks/reasoning.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import { within } from "../runtime/protocol-timeout.ts";
import { withTaskServer, type LaunchSettings } from "../runtime/task-server.ts";
import { featureEntry } from "./managed-features.ts";
import { policySummary, requirements } from "./managed-policy.ts";

const minimum = "0.172.0";
const execute = promisify(execFile);
const effort = z.enum(reasoningLevels);

const catalogModel = z.object({
  id: z.string(),
  model: z.string(),
  displayName: z.string(),
  description: z.string(),
  isDefault: z.boolean(),
  hidden: z.boolean(),
  defaultReasoningEffort: z.string(),
  supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })),
});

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

/** Worker processes inherit the local sign-in and a small environment independent of the parent host. */
export function launchSettings(
  path: string,
  env: NodeJS.ProcessEnv,
  integrations = false,
): LaunchSettings {
  return {
    executable: path,
    home: join(env.HOME ?? homedir(), ".codex"),
    env: Object.fromEntries(
      ["HOME", "PATH", "LANG", "TMPDIR", "USER", "LOGNAME"].flatMap((key) =>
        env[key] ? [[key, env[key]]] : [],
      ),
    ),
    args: integrations
      ? []
      : [
          "--disable",
          "plugins",
          "--disable",
          "hooks",
          "--disable",
          "apps",
          "--disable",
          "remote_plugin",
          "-c",
          "features.connectors=false",
          "-c",
          "features.codex_hooks=false",
        ],
  };
}

interface Discovery {
  policy?: ProviderPolicy;
  readiness: ProviderReadiness;
  models: ModelChoice[];
}

async function accountType(client: AppServerClient) {
  const { account } = z
    .object({ account: z.object({ type: z.string() }).nullable() })
    .parse(await client.request("account/read", { refreshToken: false }));

  if (!account) throw new Error("Run codex login, then recheck.");

  return account.type;
}

async function discoverModels(client: AppServerClient) {
  const models: ModelChoice[] = [];
  const catalog = await listEntries(client, "model/list", catalogModel);

  for (const model of catalog.filter((entry) => !entry.hidden)) {
    const levels = model.supportedReasoningEfforts.flatMap((entry) => {
      const parsed = effort.safeParse(entry.reasoningEffort);

      return parsed.success ? [parsed.data] : [];
    });

    const choice = {
      value: model.model,
      resolvedModel: model.model,
      displayName: model.displayName,
      description: model.description,
      supportsEffort: levels.length > 0,
      supportedEffortLevels: levels,
      resolvedEffort: effort.safeParse(model.defaultReasoningEffort).data,
    };

    if (model.isDefault) {
      models.unshift({ ...choice, value: "default", displayName: "Default" });
    }

    models.push(choice);
  }

  if (!models.length) {
    throw new Error(
      "Codex returned no available models. Check your sign-in and connection.",
    );
  }

  return models;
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

function upgradeInfo(path = ""): ProviderUpgradeInfo {
  if (/\/Caskroom\/codex\//.test(path)) {
    return {
      installation: "Homebrew",
      command: "brew upgrade --cask codex",
      note: "Recheck the CLI after updating the cask.",
    };
  }

  if (path.includes("/node_modules/@openai/codex/")) {
    return {
      installation: "npm",
      command: "npm install -g @openai/codex@latest",
      note: "Recheck the CLI after updating the npm package.",
    };
  }

  return {
    installation: "Unknown",
    note: `Use the original installer to install Codex CLI ${minimum} or later.`,
  };
}

function discoveryError(error: unknown) {
  if (
    error instanceof z.ZodError ||
    (error instanceof NativeRequestError &&
      (error.code === -32601 ||
        error.code === -32602 ||
        // Codex 0.172.0 reports unknown methods and invalid params this way.
        (error.code === -32600 &&
          error.message.startsWith("Invalid request:"))))
  ) {
    return `The CLI does not support the required app-server protocol. Install Codex CLI ${minimum} or a compatible later version, then recheck.`;
  }

  if (error instanceof NativeRequestError) {
    return "Codex could not read the account or model catalog. Check your sign-in and connection, then recheck.";
  }

  return error instanceof Error ? error.message : "Codex discovery failed.";
}

export class CodexDiscovery {
  private cache?: { until: number; result: Promise<Discovery> };
  constructor(
    private root: string,
    private env = process.env,
    private platform = process.platform,
    private arch = process.arch,
  ) {}

  read(refresh = false) {
    if (!refresh && this.cache && Date.now() < this.cache.until) {
      return this.cache.result;
    }

    const details: Record<string, string> = {
      minimum_version: minimum,
      platform: `${this.platform} ${this.arch}`,
    };

    const result = within(
      this.inspect(details),
      "Codex discovery timed out.",
      12_000,
    ).catch((): Discovery => ({
      readiness: {
        ready: false,
        message:
          "Codex discovery timed out. Check your connection, then recheck.",
        details: { ...details },
      },
      models: [],
    }));

    this.cache = { until: Date.now() + 30_000, result };

    return result;
  }

  async about(refresh: boolean): Promise<ProviderAbout> {
    const { readiness } = await this.read(refresh);

    return {
      displayName: "Codex",
      cliName: "Codex",
      readiness,
      upgrade: upgradeInfo(readiness.details.executable),
    };
  }

  async rateLimits() {
    const { readiness } = await this.read();
    const path = readiness.details.executable;
    if (!readiness.ready || !path) throw new Error(readiness.message);

    return this.withClient(launchSettings(path, this.env), async (client) =>
      (await accountType(client)) === "chatgpt"
        ? client.request("account/rateLimits/read", {})
        : null,
    );
  }

  async withConfigClient<T>(read: (client: AppServerClient) => Promise<T>) {
    const { readiness } = await this.read();
    const path = readiness.details.executable;

    // Native configuration is also available when the account is signed out.
    if (
      !path ||
      !readiness.details.version ||
      readiness.details.problem === "too_old"
    ) {
      throw new Error(readiness.message);
    }

    return this.withClient(launchSettings(path, this.env), read);
  }

  private async withClient<T>(
    launch: LaunchSettings,
    read: (client: AppServerClient) => Promise<T>,
  ) {
    return withTaskServer(this.root, this.root, launch, read);
  }

  private async inspect(details: Record<string, string>): Promise<Discovery> {
    try {
      if (
        !["darwin", "linux"].includes(this.platform) ||
        this.arch !== "arm64"
      ) {
        throw new Error("Codex worker checks cover arm64 macOS and Linux.");
      }

      const path = await executable(this.env);
      details.executable = path;
      const launch = launchSettings(path, this.env);

      const installed = await installedVersion(path, launch.env);

      if (!installed) {
        throw new Error(
          `Could not read the Codex CLI version. Check codex --version or reinstall Codex CLI ${minimum} or later, then recheck.`,
        );
      }

      details.version = installed.raw;

      if (installed.compare(minimum) < 0) {
        details.problem = "too_old";
        throw new Error(
          `Codex CLI ${installed.raw} is too old. Install ${minimum} or later, then recheck.`,
        );
      }

      return await this.withClient(launch, async (connected) => {
        const read = async () => {
          await accountType(connected);

          z.object({
            data: z.array(z.object({ id: z.string(), allowed: z.boolean() })),
          }).parse(
            await connected.request("permissionProfile/list", { limit: 1 }),
          );

          const { requirements: managed } = requirements.parse(
            await connected.request("configRequirements/read", {}),
          );

          const [models, features] = await Promise.all([
            discoverModels(connected),
            Object.keys(managed?.featureRequirements ?? {}).length
              ? within(
                  listEntries(
                    connected,
                    "experimentalFeature/list",
                    featureEntry,
                  ),
                  "Codex feature discovery timed out.",
                  1500,
                ).catch(() => undefined)
              : undefined,
          ]);

          return {
            models,
            policy: policySummary(managed, features),
          };
        };

        const discovery = await within(
          read(),
          "Codex discovery timed out. Check your connection, then recheck.",
          8000,
        );

        return { readiness: { ready: true, details }, ...discovery };
      });
    } catch (error) {
      const message = discoveryError(error);

      return { readiness: { ready: false, message, details }, models: [] };
    }
  }
}
