import { isAbsolute } from "node:path";

import { z } from "zod";

import { CachedRead } from "../../../../core/service/features/providers/cached-read.ts";
import type { CheckOptions } from "../../../../core/service/features/providers/installation-check.ts";
import type {
  ProviderAbout,
  ProviderUpgradeInfo,
} from "../../../../core/shared/about/types.ts";
import type {
  ModelChoice,
  ProviderPolicy,
  ProviderReadiness,
} from "../../../../core/shared/providers/types.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import { within } from "../runtime/protocol-timeout.ts";
import {
  CodexStartupError,
  withTaskServer,
  type LaunchSettings,
} from "../runtime/task-server.ts";
import { CodexCli, minimum } from "./executable.ts";
import { launchSettings } from "./launch-settings.ts";
import { featureEntry } from "./managed-features.ts";
import { policySummary, requirements } from "./managed-policy.ts";
import { discoverModels } from "./model-catalog.ts";
import { projectTrust } from "./project-trust.ts";

interface Discovery {
  home?: string;
  policy?: ProviderPolicy;
  readiness: ProviderReadiness;
}

async function accountType(client: AppServerClient) {
  const { account } = z
    .object({ account: z.object({ type: z.string() }).nullable() })
    .parse(await client.request("account/read", { refreshToken: false }));

  if (!account) throw new Error("Run codex login, then recheck.");

  return account.type;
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

function protocolMismatch(error: unknown) {
  return (
    error instanceof z.ZodError ||
    (error instanceof NativeRequestError &&
      (error.code === -32601 ||
        error.code === -32602 ||
        // Codex 0.172.0 reports unknown methods and invalid params this way.
        (error.code === -32600 &&
          error.message.startsWith("Invalid request:"))))
  );
}

function discoveryError(error: unknown) {
  if (protocolMismatch(error)) {
    return `The CLI does not support the required app-server protocol. Install Codex CLI ${minimum} or a compatible later version.`;
  }

  if (error instanceof NativeRequestError) {
    return "Codex could not complete the request. Check your sign-in and connection, then retry.";
  }

  return error instanceof Error ? error.message : "Codex discovery failed.";
}

export class CodexDiscovery {
  private cli: CodexCli;
  private catalog?: { scope: string; models: CachedRead<ModelChoice[]> };
  private cache?: {
    installation: ProviderReadiness;
    cwd: string;
    until: number;
    retryable: boolean;
    result: Promise<Discovery>;
  };

  constructor(
    private root: string,
    private env = process.env,
    platform = process.platform,
    arch = process.arch,
  ) {
    this.cli = new CodexCli(env, platform, arch);
  }

  /** Folder trust and session management need only a compatible local CLI. */
  async localLaunch() {
    const status = await this.cli.status({ retryFailed: true });
    const path = status.details.executable;
    if (!status.ready || !path) throw new Error(status.message);

    return launchSettings(path, this.env);
  }

  /** A relative home belongs to the directory from which the CLI starts. */
  private discoveryCwd(workspace?: string) {
    return workspace && this.env.CODEX_HOME && !isAbsolute(this.env.CODEX_HOME)
      ? workspace
      : this.root;
  }

  async read(
    options: CheckOptions = {},
    workspace?: string,
  ): Promise<Discovery> {
    const installation = await this.cli.status(options);
    const path = installation.details.executable;
    if (!installation.ready || !path) return { readiness: installation };

    const cwd = this.discoveryCwd(workspace);

    if (
      this.cache?.installation === installation &&
      this.cache.cwd === cwd &&
      Date.now() < this.cache.until &&
      !(options.retryFailed && this.cache.retryable)
    ) {
      return this.cache.result;
    }

    const timeout = "Codex discovery timed out. Check your connection.";

    let connected = false;
    let incompatible = false;
    let needsRecheck = false;

    const probe = this.withClient(
      launchSettings(path, this.env),
      (client) => {
        connected = true;

        return within(this.readPolicy(client), timeout, 8000).then(
          (policy) => ({
            readiness: installation,
            policy,
            home: client.home,
          }),
        );
      },
      cwd,
    );

    const result = within(probe, timeout, 12_000).catch((error: unknown) => {
      let message = discoveryError(error);
      incompatible = protocolMismatch(error);

      needsRecheck =
        (!connected || incompatible) && !(error instanceof CodexStartupError);

      if (needsRecheck) {
        message += " Choose Settings > About > Recheck version to retry.";
      }

      return {
        readiness: { ready: false, details: installation.details, message },
      };
    });

    const entry = {
      installation,
      cwd,
      until: Infinity,
      result,
      retryable: false,
    };

    this.cache = entry;

    void result.then(({ readiness }) => {
      entry.retryable = !readiness.ready && !incompatible;

      // A corrected configuration or renewed sign-in can recover without a CLI upgrade.
      if (!needsRecheck) {
        entry.until = Date.now() + 30_000;
      }
    });

    return result;
  }

  async models(refresh = false, workspace?: string, projectConfig = true) {
    const { readiness, home, policy } = await this.read({}, workspace);
    const path = readiness.details.executable;
    if (!readiness.ready || !path || !home) throw new Error(readiness.message);

    const launch = launchSettings(path, this.env);

    const cwd = workspace ?? this.root;
    launch.args.push(...projectTrust(cwd, cwd, projectConfig));

    const scope = JSON.stringify([
      path,
      readiness.details.version,
      home,
      cwd,
      projectConfig,
      policy?.default_effort,
    ]);

    if (this.catalog?.scope !== scope) {
      this.catalog = {
        scope,
        models: new CachedRead("provider.discovery_failed"),
      };
    }

    return this.catalog.models.get(
      () =>
        this.withClient(
          launch,
          (client) => {
            client.verifyDiscoveryHome(home);

            return discoverModels(client, cwd, policy?.default_effort);
          },
          this.discoveryCwd(workspace),
        ).catch((error: unknown) => {
          throw new Error(discoveryError(error), { cause: error });
        }),
      refresh,
    );
  }

  async about(refresh: boolean): Promise<ProviderAbout> {
    const { readiness } = await this.read({ refresh });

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

  async withConfigClient<T>(
    read: (client: AppServerClient) => Promise<T>,
    cwd = this.root,
  ) {
    return this.withClient(await this.localLaunch(), read, cwd);
  }

  private async withClient<T>(
    launch: LaunchSettings,
    read: (client: AppServerClient) => Promise<T>,
    cwd = this.root,
  ) {
    return withTaskServer(this.root, cwd, launch, read);
  }

  private async readPolicy(client: AppServerClient) {
    await accountType(client);

    z.object({
      data: z.array(z.object({ id: z.string(), allowed: z.boolean() })),
    }).parse(await client.request("permissionProfile/list", { limit: 1 }));

    const { requirements: managed } = requirements.parse(
      await client.request("configRequirements/read", {}),
    );

    const features = Object.keys(managed?.featureRequirements ?? {}).length
      ? await within(
          listEntries(client, "experimentalFeature/list", featureEntry),
          "Codex feature discovery timed out.",
          1500,
        ).catch(() => undefined)
      : undefined;

    return policySummary(managed, features);
  }
}
