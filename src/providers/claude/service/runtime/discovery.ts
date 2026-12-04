import { tmpdir } from "node:os";

import {
  query,
  resolveSettings,
  type Query,
  type Settings,
} from "@anthropic-ai/claude-agent-sdk";

import { CachedRead } from "../../../../core/service/features/providers/cached-read.ts";
import {
  logError,
  logEvent,
} from "../../../../core/service/platform/logging/logger.ts";
import type {
  ModelChoice,
  ProviderPolicy,
} from "../../../../core/shared/providers/types.ts";
import {
  claudeOverrideDefaults,
  claudePermissionModes,
  MODE_DISABLED_BY_POLICY,
  type ClaudeOverrides,
} from "../../shared/permissions.ts";
import {
  policySettings,
  readSessionSettings,
  settingsBlockMode,
  type SessionSettings,
  type SettingsReader,
} from "../configuration/session-settings.ts";
import { otherPolicyKeys, policyNotes } from "./policy-notes.ts";
import { turnlessSession } from "./session-reads.ts";

type Discovered = { models: ModelChoice[]; policy?: ProviderPolicy };

const SETTINGS_REASON = "Not available with your Claude Code setup";

const runsAsRoot = () =>
  process.getuid?.() === 0 && process.env.IS_SANDBOX !== "1";

/**
 * Modes the session's settings turn off, which a task would lose too. Claude
 * Code doesn't report which modes it allows, and refuses Bypass as root.
 */
function blockedModes(settings: SessionSettings | undefined) {
  const policy = policySettings(settings);

  return claudePermissionModes.flatMap((value) =>
    settingsBlockMode(value, settings?.effective) ||
    (value === "bypassPermissions" && runsAsRoot())
      ? [
          {
            value,
            fallback: "default",
            reason: settingsBlockMode(value, policy)
              ? MODE_DISABLED_BY_POLICY
              : SETTINGS_REASON,
          },
        ]
      : [],
  );
}

/**
 * Where policy comes from. `resolveSettings` sees what's on this computer and
 * not the admin console's, so policy only the session sees is the console's.
 */
async function policySource(
  resolve: typeof resolveSettings,
): Promise<ProviderPolicy["source"]> {
  try {
    const managed = (await resolve()).sources.find(
      ({ source }) => source === "managed",
    );

    return !managed || managed.policyOrigin === "remote" ? "console" : "device";
  } catch (error) {
    logError("provider.policy_source_failed", error);

    return undefined;
  }
}

/** The model ID a catalog entry runs. */
const modelId = ({ value, resolvedModel }: ModelChoice) =>
  resolvedModel ?? value;

/** The catalog's entry for a model ID, other than Default. */
const catalogEntry = (models: ModelChoice[], model: string) =>
  models.find(
    ({ value, resolvedModel }) =>
      value !== "default" && resolvedModel === model,
  );

/** Each model's own reasoning default or cap, by model name, when policy sets any. */
function byModel(
  policy: Settings,
  setting: "effortLevel" | "maxEffortLevel",
  field: "model_default_effort" | "model_max_effort",
) {
  const levels = Object.entries(policy.modelSettings ?? {}).flatMap(
    ([model, settings]) =>
      settings[setting] ? [[model, settings[setting]]] : [],
  );

  return levels.length ? { [field]: Object.fromEntries(levels) } : {};
}

/**
 * Each entry with the reasoning it runs by default, and the Default entry
 * named Default and described as the model it runs. Claude Code's own
 * description reflects a managed allowlist, and misses a model that settings
 * or policy set.
 */
function withResolvedDefaults(
  models: ModelChoice[],
  settings: SessionSettings | undefined,
  efforts: Map<string, string> = new Map(),
) {
  const applied = settings?.applied?.model;
  const managed = !!policySettings(settings)?.model;

  return models.map((choice) => {
    const effort =
      choice.value === "default"
        ? settings?.applied?.effort
        : efforts.get(modelId(choice));

    const withEffort = effort ? { ...choice, resolvedEffort: effort } : choice;

    if (choice.value !== "default") return withEffort;

    // Named Default, as other providers name theirs, without Claude Code's
    // "(recommended)".
    const named = { ...withEffort, displayName: "Default" };

    if (!applied || choice.resolvedModel === applied) return named;

    const match = catalogEntry(models, applied);

    return {
      ...named,
      resolvedModel: applied,
      description: `Use the default model (currently ${match?.displayName ?? applied})${managed ? " · Set by managed policy" : ""}`,
      ...(match
        ? {
            supportsEffort: match.supportsEffort,
            supportedEffortLevels: match.supportedEffortLevels,
          }
        : {}),
    };
  });
}

/** What applies to new tasks, given the session's settings. */
async function policyFrom(
  settings: SessionSettings | undefined,
  models: ModelChoice[],
  resolve: typeof resolveSettings,
): Promise<ProviderPolicy | undefined> {
  const policy = policySettings(settings);
  const applied = settings?.applied;
  const modes = blockedModes(settings);

  if (!policy) {
    return modes.length
      ? { managed: false, blocked: modes, notes: [] }
      : undefined;
  }

  const source = await policySource(resolve);

  return {
    managed: true,
    ...(source ? { source } : {}),
    blocked: modes,
    ...(policy.availableModels
      ? {
          available_models: policy.availableModels,
          available_models_match: policy.availableModelsMatch ?? "prefix",
        }
      : {}),
    ...(policy.model && applied
      ? {
          default_model: {
            id: applied.model,
            name:
              catalogEntry(models, applied.model)?.displayName ?? applied.model,
          },
        }
      : {}),
    ...(policy.effortLevel ? { default_effort: policy.effortLevel } : {}),
    ...byModel(policy, "effortLevel", "model_default_effort"),
    ...(policy.maxEffortLevel ? { max_effort: policy.maxEffortLevel } : {}),
    ...byModel(policy, "maxEffortLevel", "model_max_effort"),
    ...(policy.permissions?.denyInsteadOfPrompting
      ? { prompts_denied: true }
      : {}),
    notes: policyNotes(policy),
  };
}

/**
 * The reasoning a model runs by default, read with the session switched to it.
 * The `model` flag switches the session itself, even over a managed model, and
 * far faster than `setModel`.
 */
async function effortOn(session: Query & SettingsReader, choice: ModelChoice) {
  await session.applyFlagSettings({ model: choice.value });
  const applied = (await readSessionSettings(session))?.applied;

  return applied?.model === modelId(choice)
    ? (applied.effort ?? undefined)
    : undefined;
}

/**
 * The reasoning each model with effort support runs by default, by model ID.
 * Claude Code reports only the session model's, and each model has its own.
 */
async function modelEfforts(
  session: Query & SettingsReader,
  models: ModelChoice[],
) {
  const efforts = new Map<string, string>();

  // An alias and its full ID read once.
  const reasoning = new Map(
    models
      .filter(
        (choice) =>
          choice.value !== "default" &&
          choice.supportsEffort !== false &&
          !!choice.supportedEffortLevels?.length,
      )
      .map((choice) => [modelId(choice), choice]),
  );

  try {
    for (const [id, choice] of reasoning) {
      const effort = await effortOn(session, choice);
      if (effort) efforts.set(id, effort);
    }
  } catch (error) {
    // Models stay useful with the levels read so far.
    logError("provider.effort_read_failed", error);
  }

  return efforts;
}

/** Reads the session's settings and policy, and logs what was found. */
async function readPolicy(
  session: Query & SettingsReader,
  models: ModelChoice[],
  resolve: typeof resolveSettings,
  scoped: boolean,
  started: number,
) {
  const settings = await readSessionSettings(session);
  const efforts = settings ? await modelEfforts(session, models) : new Map();
  const found = await policyFrom(settings, models, resolve);

  logEvent("info", "provider.policy_read", {
    // Whether a project's own settings applied, without naming the project.
    scoped,
    duration_ms: Math.round(performance.now() - started),
    // Without the session's settings, whether policy applies is unknown.
    settings_read: !!settings,
    managed: settings ? (found?.managed ?? false) : undefined,
    source: found?.source,
    blocked: found?.blocked.map(({ value }) => value).join(","),
    available_models: found?.available_models?.join(","),
    notes: found?.notes.map(({ label }) => label).join(","),
    other_keys: otherPolicyKeys(policySettings(settings) ?? {}).join(","),
    applied_model: settings?.applied?.model,
    applied_effort: settings?.applied?.effort ?? undefined,
    model_efforts: efforts.size,
  });

  return { settings, efforts, policy: found };
}

/** Read models and policy in a turnless session with the task's settings and folder. */
export class ClaudeDiscovery {
  private catalog = new CachedRead<Discovered>("provider.discovery_failed");

  private settingsPolicy = new CachedRead<ProviderPolicy | undefined>(
    "provider.policy_read_failed",
  );

  constructor(
    private launch: typeof query,
    private executable: string,
    private configuration: Pick<
      ClaudeOverrides,
      "settings_files"
    > = claudeOverrideDefaults,
    private resolve: typeof resolveSettings = resolveSettings,
    private cwd?: string,
  ) {}

  async models(refresh = false) {
    return (await this.catalog.get(() => this.discover(true), refresh)).models;
  }

  async policy() {
    // A picker already reads policy alongside the models. A start only needs settings.
    const current = this.catalog.current();

    const readSettings = () =>
      this.settingsPolicy.get(async () => (await this.discover(false)).policy);

    return current
      ? current.then((result) => result.policy, readSettings)
      : readSettings();
  }

  private async discover(includeModels: boolean) {
    const started = performance.now();

    const turnless = turnlessSession(
      this.launch,
      this.configuration.settings_files,
      {
        pathToClaudeCodeExecutable: this.executable,
        // Outside any project unless one is given, as a folder's own settings
        // apply only to tasks there.
        cwd: this.cwd ?? tmpdir(),
        permissionMode: "default",
        canUseTool: async () => ({
          behavior: "deny",
          message: "Model discovery cannot execute tools",
        }),
      },
    );

    const { session, timeout } = turnless;

    try {
      const models = includeModels
        ? await Promise.race([session.supportedModels(), timeout])
        : [];

      // Models stay useful without it, and tasks are still checked as they run.
      const read = await Promise.race([
        readPolicy(session, models, this.resolve, !!this.cwd, started),
        timeout,
      ]).catch((error: unknown) => {
        logError("provider.policy_read_failed", error);

        return undefined;
      });

      const policy = read?.policy;

      return {
        models: withResolvedDefaults(models, read?.settings, read?.efforts),
        ...(policy ? { policy } : {}),
      };
    } finally {
      turnless.close();
    }
  }
}
