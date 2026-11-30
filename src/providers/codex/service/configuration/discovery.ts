import { z } from "zod";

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
import { reasoningLevels } from "../../../../core/shared/tasks/reasoning.ts";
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

interface Discovery {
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
  private cli: CodexCli;
  private cache?: {
    installation: ProviderReadiness;
    until: number;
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

  async read(options: CheckOptions = {}): Promise<Discovery> {
    const installation = await this.cli.status(options);
    const path = installation.details.executable;
    if (!installation.ready || !path) return { readiness: installation };

    if (
      this.cache?.installation === installation &&
      Date.now() < this.cache.until
    ) {
      return this.cache.result;
    }

    const result = within(
      this.inspect(path, installation.details),
      "Codex discovery timed out. Check your connection, then recheck.",
      12_000,
    ).catch((error: unknown) => ({
      readiness: {
        ready: false,
        details: installation.details,
        message: discoveryError(error),
      },
    }));

    this.cache = { installation, until: Date.now() + 30_000, result };

    return result;
  }

  async models() {
    const { readiness } = await this.read();
    const path = readiness.details.executable;
    if (!readiness.ready || !path) throw new Error(readiness.message);

    return this.withClient(launchSettings(path, this.env), (client) =>
      within(discoverModels(client), "Codex model discovery timed out.", 8000),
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

  private async withClient<T>(
    launch: LaunchSettings,
    read: (client: AppServerClient) => Promise<T>,
  ) {
    return withTaskServer(this.root, this.root, launch, read);
  }

  private inspect(
    path: string,
    details: Record<string, string>,
  ): Promise<Discovery> {
    const launch = launchSettings(path, this.env);

    return this.withClient(launch, (client) =>
      within(
        this.readPolicy(client),
        "Codex discovery timed out. Check your connection, then recheck.",
        8000,
      ),
    ).then((policy) => ({ readiness: { ready: true, details }, policy }));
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
