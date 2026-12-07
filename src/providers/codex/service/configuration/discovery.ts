import { isAbsolute } from "node:path";

import compareVersions from "semver/functions/compare.js";
import { z } from "zod";

import { CachedRead } from "../../../../core/service/features/providers/cached-read.ts";
import type { CheckOptions } from "../../../../core/service/features/providers/cached-read.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import { within } from "../../../../core/service/platform/timeout.ts";
import type { ProviderAbout } from "../../../../core/shared/about/types.ts";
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
import { CodexStartupError, withTaskServer } from "../runtime/task-server.ts";
import { CodexCli, minimum, qualified } from "./executable.ts";
import { launchSettings } from "./launch-settings.ts";
import { featureEntry } from "./managed-features.ts";
import { policySummary, readRequirements } from "./managed-policy.ts";
import { discoverModels } from "./model-catalog.ts";
import { projectTrust } from "./project-trust.ts";
import { codexUpgradeInfo } from "./upgrade.ts";

interface Discovery {
  home?: string;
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
  workspaceRouting: z.object({ chatgptAccountId: z.string() }).nullish(),
});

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
  private catalog = new CachedRead<ModelChoice[]>({
    failureEvent: "provider.discovery_failed",
  });

  private policy = new CachedRead<{
    value: Discovery;
    needsRecheck?: boolean;
    retryable?: boolean;
  }>({
    ttl: (result) => (result.needsRecheck ? Infinity : 30_000),
    retryable: (result) => !!result.retryable,
  });

  constructor(
    private root: string,
    private env = process.env,
    private platform = process.platform,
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
    const installation = await this.installation(options);
    const path = installation.details.executable;
    if (!installation.ready || !path) return { readiness: installation };

    const cwd = this.discoveryCwd(workspace);

    const result = await this.policy.get(
      () => this.probe(installation, path, cwd),
      options,
      [installation, cwd],
    );

    return result.value;
  }

  /** Task and catalog reads need the signed-in installation and its verified home. */
  async ready(options: CheckOptions = {}, workspace?: string) {
    const { readiness, home, policy } = await this.read(options, workspace);
    const { executable: path, version } = readiness.details;
    if (!readiness.ready || !path || !home) throw new Error(readiness.message);

    return { path, version, home, policy };
  }

  private async probe(
    installation: ProviderReadiness,
    path: string,
    cwd: string,
  ) {
    const timeout = "Codex discovery timed out. Check your connection.";

    const progress = { connected: false };

    const probe = withTaskServer(
      cwd,
      launchSettings(path, this.env),
      async (client) => {
        progress.connected = true;

        // Quota reads start from the root, which may resolve a relative home differently.
        const policy = await within(
          this.readPolicy(client, cwd === this.root),
          timeout,
          8000,
        );

        return { readiness: installation, policy, home: client.home };
      },
    );

    try {
      return { value: await within(probe, timeout, 12_000) };
    } catch (error) {
      const incompatible = protocolMismatch(error);

      const needsRecheck =
        (!progress.connected || incompatible) &&
        !(error instanceof CodexStartupError);

      const message =
        discoveryError(error) +
        (needsRecheck
          ? " Choose Settings > About > Recheck version to retry."
          : "");

      return {
        value: {
          readiness: { ready: false, details: installation.details, message },
        },
        needsRecheck,
        retryable: !incompatible,
      };
    }
  }

  async models(refresh = false, workspace?: string, projectConfig = true) {
    const { path, version, home, policy } = await this.ready({}, workspace);

    const launch = launchSettings(path, this.env);

    const cwd = workspace ?? this.root;
    launch.args.push(...projectTrust(cwd, cwd, projectConfig));

    return this.catalog.get(
      () =>
        withTaskServer(this.discoveryCwd(workspace), launch, (client) => {
          client.verifyDiscoveryHome(home);

          return discoverModels(client, cwd, policy?.default_effort);
        }).catch((error: unknown) => {
          throw new Error(discoveryError(error), { cause: error });
        }),
      { refresh },
      [path, version, home, cwd, projectConfig, policy?.default_effort],
    );
  }

  async about(refresh: boolean): Promise<ProviderAbout> {
    const { readiness } = await this.read({ refresh });
    const { version, executable, problem } = readiness.details;

    const upgrade = await codexUpgradeInfo(
      version ? executable : undefined,
      this.env,
      this.platform,
    );

    if (refresh) {
      logEvent("info", "about.codex_rechecked", {
        ready: readiness.ready,
        problem,
        version,
        executable,
        installation: upgrade.installation,
      });
    }

    return {
      displayName: "Codex",
      cliName: "Codex",
      readiness,
      upgrade,
      updateUrl:
        "https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-codex-update",
      recommended: version
        ? {
            version: qualified,
            behind: compareVersions(version, qualified) < 0,
          }
        : undefined,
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

  /** Readiness reads in the quota's Codex home can also discover an account change. */
  private async readAccount(client: AppServerClient, observe = true) {
    const request = ++this.accountRequest;

    const { account, userId, workspaceRouting } = accountResponse.parse(
      await client.request("account/read", { refreshToken: false }),
    );

    const scope = JSON.stringify([
      account?.type,
      userId ?? account?.email,
      // Workspace names can repeat, so prefer the workspace ID.
      workspaceRouting?.chatgptAccountId ?? account?.workspaceName,
      account?.planType,
    ]);

    if (observe) {
      this.observeAccount(request, scope, account?.type !== "chatgpt");
    }

    return { scope, type: account?.type };
  }

  /** Keep a later account or installation observation if calls return out of order. */
  private observeAccount(request: number, scope: string, noPlan: boolean) {
    if (request <= this.observedRequest) return;
    this.observedRequest = request;
    this.planUsage.followAccount(scope, noPlan);
  }

  async withConfigClient<T>(
    read: (client: AppServerClient) => Promise<T>,
    cwd = this.root,
  ) {
    return withTaskServer(cwd, await this.localLaunch(), read);
  }

  private async readPolicy(client: AppServerClient, observeAccount: boolean) {
    const { type } = await this.readAccount(client, observeAccount);
    if (!type) throw new Error("Run codex login, then recheck.");

    z.object({
      data: z.array(z.object({ id: z.string(), allowed: z.boolean() })),
    }).parse(await client.request("permissionProfile/list", { limit: 1 }));

    const managed = await readRequirements(client);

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
