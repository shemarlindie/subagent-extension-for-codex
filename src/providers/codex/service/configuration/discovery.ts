import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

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
import { integrationConfig } from "./integrations.ts";
import { childPolicy, featureEntry } from "./managed-features.ts";
import { policySummary, requirements } from "./managed-policy.ts";

const qualified = "0.172.0";
const execute = promisify(execFile);
const effort = z.enum(reasoningLevels);

const agentConfig = z.object({
  config: integrationConfig.pick({ agents: true }),
});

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
    `Install Codex CLI ${qualified} on the service's PATH, then recheck.`,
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

function upgradeInfo(path = ""): ProviderUpgradeInfo {
  if (/\/Caskroom\/codex\//.test(path)) {
    return {
      installation: "Homebrew",
      command: "brew upgrade --cask codex",
      note: "Check that the cask supplies the qualified CLI version.",
    };
  }

  if (path.includes("/node_modules/@openai/codex/")) {
    return {
      installation: "npm",
      command: `npm install -g @openai/codex@${qualified}`,
      note: "Install the qualified CLI version with npm.",
    };
  }

  return {
    installation: "Unknown",
    note: "Use the original installer to install Codex CLI " + qualified + ".",
  };
}

function discoveryError(error: unknown) {
  if (error instanceof z.ZodError) {
    return "The CLI returned an incompatible experimental protocol. Install the qualified version and recheck.";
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

    const result = within(
      this.inspect(),
      "Codex discovery timed out.",
      12_000,
    ).catch((): Discovery => ({
      readiness: {
        ready: false,
        message:
          "Codex discovery timed out. Check your connection, then recheck.",
        details: {
          qualified_version: qualified,
          platform: this.platform + " " + this.arch,
        },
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

  private async withClient<T>(
    launch: LaunchSettings,
    read: (client: AppServerClient) => Promise<T>,
  ) {
    return withTaskServer(this.root, this.root, launch, read);
  }

  private async inspect(): Promise<Discovery> {
    const details: Record<string, string> = {
      qualified_version: qualified,
      platform: `${this.platform} ${this.arch}`,
    };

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

      const { stdout } = await execute(path, ["--version"], {
        env: launch.env,
        timeout: 3000,
        maxBuffer: 4096,
      });

      const installed = /^codex-cli (\S+)$/.exec(stdout.trim())?.[1];
      if (installed) details.version = installed;

      if (installed !== qualified) {
        throw new Error(
          `Install the qualified Codex CLI ${qualified}, then recheck.`,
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

          const [models, features, agentsEnabled] = await Promise.all([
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
            childPolicy(managed?.featureRequirements) === "required"
              ? within(
                  connected.request("config/read", {}),
                  "Codex configuration discovery timed out.",
                  1500,
                )
                  .then(
                    (value) => agentConfig.parse(value).config.agents?.enabled,
                  )
                  .catch(() => undefined)
              : undefined,
          ]);

          return {
            models,
            policy: policySummary(managed, features, agentsEnabled),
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
