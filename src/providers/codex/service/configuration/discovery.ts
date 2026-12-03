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
import { CodexPlanUsage } from "../reporting/plan-usage.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "../runtime/app-server-client.ts";
import { listEntries } from "../runtime/list-entries.ts";
import { within } from "../runtime/protocol-timeout.ts";
import { withTaskServer, type LaunchSettings } from "../runtime/task-server.ts";
import { CodexCli, minimum } from "./executable.ts";
import { launchSettings } from "./launch-settings.ts";
import { featureEntry } from "./managed-features.ts";
import { policySummary, requirements } from "./managed-policy.ts";
import { discoverModels } from "./model-catalog.ts";

interface Discovery {
  policy?: ProviderPolicy;
  readiness: ProviderReadiness;
}

const accountResponse = z.object({
  account: z
    .object({
      type: z.string(),
      email: z.string().nullish(),
      workspaceName: z.string().nullish(),
      planType: z.string().nullish(),
    })
    .nullable(),
  userId: z.string().nullish(),
});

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
  private accountRequest = 0;
  private observedRequest = 0;
  private catalog?: { scope: string; models: CachedRead<ModelChoice[]> };
  private cache?: {
    installation: ProviderReadiness;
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

  /** A missing or incompatible installation has no quota to display. */
  private async installation(options: CheckOptions) {
    const request = ++this.accountRequest;
    const status = await this.cli.status(options);

    if (
      !status.ready &&
      (!status.details.executable || status.details.problem === "too_old")
    ) {
      this.observeAccount(request, "no compatible CLI", true);
    }

    return status;
  }

  /** Folder trust and session management need only a compatible local CLI. */
  async localLaunch() {
    const status = await this.installation({ retryFailed: true });
    const path = status.details.executable;
    if (!status.ready || !path) throw new Error(status.message);

    return launchSettings(path, this.env);
  }

  async read(options: CheckOptions = {}): Promise<Discovery> {
    const installation = await this.installation(options);
    const path = installation.details.executable;
    if (!installation.ready || !path) return { readiness: installation };

    if (
      this.cache?.installation === installation &&
      Date.now() < this.cache.until &&
      !(options.retryFailed && this.cache.retryable)
    ) {
      return this.cache.result;
    }

    const timeout = "Codex discovery timed out. Check your connection.";

    let connected = false;
    let incompatible = false;

    const probe = this.withClient(launchSettings(path, this.env), (client) => {
      connected = true;

      return within(this.readPolicy(client), timeout, 8000);
    });

    const result = within(probe, timeout, 12_000).then(
      (policy) => ({ readiness: installation, policy }),
      (error: unknown) => {
        let message = discoveryError(error);
        incompatible = protocolMismatch(error);

        if (!connected || incompatible) {
          message += " Choose Settings > About > Recheck version to retry.";
        }

        return {
          readiness: { ready: false, details: installation.details, message },
        };
      },
    );

    const entry = { installation, until: Infinity, result, retryable: false };
    this.cache = entry;

    void result.then(({ readiness }) => {
      entry.retryable = !readiness.ready && !incompatible;
      // A running server can recover from a sign-in or policy read failure.
      if (connected && !incompatible) entry.until = Date.now() + 30_000;
    });

    return result;
  }

  async models(refresh = false) {
    const { readiness } = await this.read();
    const path = readiness.details.executable;
    if (!readiness.ready || !path) throw new Error(readiness.message);

    const launch = launchSettings(path, this.env);

    const scope = JSON.stringify([
      path,
      readiness.details.version,
      launch.home,
    ]);

    if (this.catalog?.scope !== scope) {
      this.catalog = {
        scope,
        models: new CachedRead("provider.discovery_failed"),
      };
    }

    return this.catalog.models.get(
      () =>
        this.withClient(launch, discoverModels).catch((error: unknown) => {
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

  readonly planUsage = new CodexPlanUsage(() =>
    this.withConfigClient(async (client) => {
      const { scope, type } = await this.readAccount(client);

      const limits =
        type === "chatgpt"
          ? await client.request("account/rateLimits/read", {})
          : null;

      return { scope, limits };
    }),
  );

  /** Readiness and quota reads can both discover an account change. */
  private async readAccount(client: AppServerClient) {
    const request = ++this.accountRequest;

    const { account, userId } = accountResponse.parse(
      await client.request("account/read", { refreshToken: false }),
    );

    const scope = JSON.stringify([
      account?.type,
      userId ?? account?.email,
      account?.workspaceName,
      account?.planType,
    ]);

    this.observeAccount(request, scope, account?.type !== "chatgpt");

    return { scope, type: account?.type };
  }

  /** Keep a later account or installation observation if calls return out of order. */
  private observeAccount(request: number, scope: string, noPlan: boolean) {
    if (request <= this.observedRequest) return;
    this.observedRequest = request;
    this.planUsage.followAccount(scope, noPlan);
  }

  async withConfigClient<T>(read: (client: AppServerClient) => Promise<T>) {
    return this.withClient(await this.localLaunch(), read);
  }

  private async withClient<T>(
    launch: LaunchSettings,
    read: (client: AppServerClient) => Promise<T>,
  ) {
    return withTaskServer(this.root, this.root, launch, read);
  }

  private async readPolicy(client: AppServerClient) {
    const { type } = await this.readAccount(client);
    if (!type) throw new Error("Run codex login, then recheck.");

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
