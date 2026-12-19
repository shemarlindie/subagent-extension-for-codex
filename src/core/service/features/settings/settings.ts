import { eq } from "drizzle-orm";
import { z } from "zod";

import {
  providerMetadata,
  type ProviderMetadata,
} from "../../../shared/providers/metadata.ts";
import {
  modelProvider,
  splitModel,
  type ModelCatalog,
} from "../../../shared/providers/model-provider.ts";
import {
  providerDefinitions,
  providerSettingsFor,
} from "../../../shared/providers/registry.ts";
import {
  profileModel,
  resolveModelDefaults,
  taskProvider,
} from "../../../shared/settings/model-defaults.ts";
import {
  modelScopes,
  type ScopeInput,
} from "../../../shared/settings/model-scope.ts";
import { settingAt } from "../../../shared/settings/setting-path.ts";
import { settingText } from "../../../shared/settings/setting-text.ts";
import {
  settingsSections,
  unsupportedEffortWarning,
} from "../../../shared/settings/settings-document.ts";
import {
  mergeSettings,
  settingPaths,
  settingSchemaAt,
  settingsDefaults,
  settingsPatchSchema,
  settingsSchema,
  userOnlySetting,
  type SettingsValues,
} from "../../../shared/settings/settings-schema.ts";
import {
  modelNameSchema,
  reasoningSchema,
  type InputAuthority,
} from "../../../shared/tasks/model.ts";
import { scalarText } from "../../../shared/text.ts";
import { type Database } from "../../platform/database/database.ts";
import { checkStored, decodeStored } from "../../platform/database/decode.ts";
import type { HostAdapter } from "../../platform/host/host-adapter.ts";
import { userSettings } from "./schema.ts";
import {
  settingsReadOutputSchema,
  settingsUpdateSchema,
} from "./settings-tool-schemas.ts";

type JsonSchema = Record<string, unknown> & {
  properties?: Record<string, JsonSchema>;
};

/** A JSON Schema's node for a dotted settings path. */
function jsonSchemaAt(schema: JsonSchema, path: string) {
  const node = path
    .split(".")
    .reduce<JsonSchema | undefined>(
      (node, key) => node?.properties?.[key],
      schema,
    );

  if (!node) throw new Error(`The settings schema has no ${path}.`);

  return node;
}

function enabledEntries<T>(record: Record<string, T>, ids: string[]) {
  return Object.fromEntries(
    Object.entries(record).filter(([id]) => ids.includes(id)),
  );
}

/** A task budget from a saved limit: its amount when on, otherwise no limit. */
const limit = ({ enabled, amount }: { enabled: boolean; amount: number }) =>
  enabled ? amount : null;

/** Each host saves its own default task provider. */
export type SettingsHost = Pick<HostAdapter, "id" | "defaultProvider">;

/** The stored body: the values, plus each host's saved task provider. */
const storedSchema = z.looseObject({
  host_providers: z.record(z.string(), z.string()).optional(),
});

type SavedSettings = {
  values: SettingsValues;
  hostProviders: Record<string, string>;
};

export class Settings {
  readonly providers: () => [string, ...string[]];
  constructor(
    private database: Database,
    providers: () => string[],
    private metadata: (
      provider: string,
    ) => ProviderMetadata | undefined = providerMetadata,
    /** Tells the owner's panels to read their view again. */
    private changed: (owner: string) => void = () => {},
  ) {
    // Settings cover providers with presentation metadata. A service without
    // any still needs a valid provider default; tasks can still choose other
    // providers explicitly.
    this.providers = () => {
      const [first, ...rest] = providers().filter((provider) =>
        this.metadata(provider),
      );

      return first ? [first, ...rest] : [providerDefinitions()[0].id];
    };
  }

  /** The values a new user starts with, which resets restore. */
  defaults(host?: SettingsHost): SettingsValues {
    const providers = this.providers();

    return settingsDefaults(
      host && providers.includes(host.defaultProvider)
        ? host.defaultProvider
        : providers[0],
    );
  }

  /**
   * The owner's saved settings, with a provider that's still enabled. With a
   * host, the task provider is the one saved for that host, or its default.
   */
  values(owner: string, host?: SettingsHost): SettingsValues {
    return this.effective(this.saved(owner), host);
  }

  /** Applies the requested host to a freshly read or merged settings object. */
  private effective(
    { values, hostProviders }: SavedSettings,
    host?: SettingsHost,
  ) {
    const provider = host
      ? (hostProviders[host.id] ?? host.defaultProvider)
      : values.task.provider;

    // A saved provider can disappear when the service configuration changes.
    const enabled = this.providers();

    values.task.provider = enabled.includes(provider) ? provider : enabled[0];

    return values;
  }

  private saved(owner: string): SavedSettings {
    const row = this.database.orm
      .select({ body: userSettings.body })
      .from(userSettings)
      .where(eq(userSettings.owner, owner))
      .get();

    if (!row) return { values: this.defaults(), hostProviders: {} };

    const record = `settings for ${owner}`;

    const { host_providers: hostProviders, ...stored } = decodeStored(
      storedSchema,
      row.body,
      record,
    );

    // Retired global defaults never migrate into provider or profile choices.
    if (
      stored.models &&
      typeof stored.models === "object" &&
      !Array.isArray(stored.models)
    ) {
      delete (stored.models as Record<string, unknown>).global;
    }

    const values = checkStored(settingsSchema(), stored, record);

    // Before host-specific defaults, Codex was the only host.
    return {
      values,
      hostProviders: hostProviders ?? { codex: values.task.provider },
    };
  }

  /** A fixture worker can show another provider’s settings alongside its own model defaults. */
  private groups(providers = this.providers()) {
    return {
      options: providerSettingsFor(providers).map(({ id }) => id),
      models: providerDefinitions()
        .map(({ id }) => id)
        .filter((id) => providers.includes(id)),
    };
  }

  private shown(values: SettingsValues, groups = this.groups()) {
    return {
      ...values,
      providers: enabledEntries(values.providers, groups.options),
      models: {
        ...values.models,
        providers: enabledEntries(values.models.providers, groups.models),
      },
    };
  }

  read(
    owner: string,
    catalogs: ScopeInput["catalogs"] = [],
    host?: SettingsHost,
  ) {
    const providers = this.providers();
    const groups = this.groups(providers);
    const modelProviders = groups.models;

    catalogs = catalogs
      .filter((catalog) => providers.includes(catalog.provider))
      .map(({ provider, models, policy }) => ({ provider, models, policy }));

    // Agents update through this schema, so it lists what an update accepts.
    const schema = z.toJSONSchema(settingsPatchSchema()) as JsonSchema;
    jsonSchemaAt(schema, "task.provider").enum = providers;
    const providerModels = jsonSchemaAt(schema, "models.providers");
    const providerSettings = jsonSchemaAt(schema, "providers");

    providerSettings.properties = enabledEntries(
      providerSettings.properties ?? {},
      groups.options,
    );

    providerModels.properties = enabledEntries(
      providerModels.properties ?? {},
      modelProviders,
    );

    const values = this.shown(this.values(owner, host), groups);
    const scopes = { values, providers, catalogs, modelProviders };

    const resolved = modelScopes(scopes);
    const sections = settingsSections(scopes, resolved);

    // Agents read choices and notes from the schema; the panel reads sections,
    // whose intros explain the same chain from each section's side.
    const modelNote =
      "Blank inherits the next default: the task's worker profile, then its provider, then the provider's own default. A model chosen for a task overrides these.";

    const profileNote =
      "A profile model names its provider, as in claude:default or codex:<model>, and the profile's tasks run on that provider.";

    for (const info of resolved) {
      const modelField = jsonSchemaAt(schema, info.row.model.path);
      const effortField = jsonSchemaAt(schema, info.row.effort.path);

      modelField.description = info.providerScope
        ? modelNote
        : `${modelNote} ${profileNote}`;

      if (info.row.model.options) {
        modelField.enum = info.row.model.options.map((option) => option.value);
      }

      effortField.enum = info.row.effort.options.map((option) => option.value);

      effortField.description = [
        "Inherit uses the next level, like models.",
        info.levels === undefined
          ? "Reasoning support is unknown. The provider checks it when a task starts."
          : `Supported reasoning for ${info.provider} model ${info.effectiveModel}: ${info.levels.length ? info.levels.join(", ") : "provider runtime default only"}.`,
        !info.providerScope && "Applies to every provider.",
        info.row.effort.unsupported && unsupportedEffortWarning,
      ]
        .filter(Boolean)
        .join(" ");
    }

    return settingsReadOutputSchema.parse({
      schema,
      values,
      defaults: this.shown(this.defaults(host), groups),
      sections,
      section_input: { providers, modelProviders, catalogs },
    });
  }

  /** Saves a partial update. With a host, the task provider is saved for it. */
  update(
    owner: string,
    input: unknown,
    authority: InputAuthority = "user",
    host?: SettingsHost,
  ) {
    const { set } = settingsUpdateSchema().parse(input);

    const userOnly =
      authority === "user"
        ? undefined
        : settingPaths(set).find((path) => userOnlySetting(path));

    if (userOnly) {
      const schema = settingSchemaAt(userOnly);
      const label = schema ? settingText(schema).label : userOnly;
      throw new Error(`Changing ${label} requires a user decision in settings`);
    }

    const provider = settingAt(set, "task.provider");

    if (
      provider !== undefined &&
      !this.providers().includes(scalarText(provider))
    ) {
      throw new Error("Provider is not enabled");
    }

    // Synchronous read/merge/write preserves omitted fields across concurrent requests.
    const saved = this.saved(owner);
    const current = this.effective(saved);
    const { hostProviders } = saved;

    const values = settingsSchema().parse(
      mergeSettings(current, z.record(z.string(), z.unknown()).parse(set)),
    );

    if (host && provider !== undefined) {
      hostProviders[host.id] = scalarText(provider);
      values.task.provider = current.task.provider;
    }

    const body = JSON.stringify({ ...values, host_providers: hostProviders });

    this.database.orm
      .insert(userSettings)
      .values({ owner, body })
      .onConflictDoUpdate({ target: userSettings.owner, set: { body } })
      .run();

    this.changed(owner);

    return {
      values: this.shown(this.effective({ values, hostProviders }, host)),
    };
  }

  /**
   * Whether resolving a start request needs model catalogs: the model that
   * decides its provider, the request's or else its profile's, is a bare ID
   * only a catalog can place. A request that names both a provider and a
   * model runs them as given.
   */
  needsCatalogs(owner: string, input: unknown) {
    const args = z.record(z.string(), z.unknown()).parse(input);
    const values = this.values(owner);
    const requested = scalarText(args.model);
    if (requested && args.provider !== undefined) return false;

    const model =
      requested ||
      profileModel(
        values,
        scalarText(args.worker_profile ?? values.task.worker_profile),
      );

    return Boolean(model) && !splitModel(model).provider;
  }

  /**
   * A start request with saved defaults filled in. The provider is the one
   * the request names, then the one its model belongs to, then the one the
   * profile's saved model belongs to, then the default. `catalogs` identify
   * a bare model ID.
   */
  taskInput(
    owner: string,
    input: unknown,
    catalogs: ModelCatalog[] = [],
    host?: SettingsHost,
  ) {
    const args = z.record(z.string(), z.unknown()).parse(input);

    if (args.model !== undefined) {
      args.model = modelNameSchema.parse(args.model);
    }

    if (args.reasoning_effort !== undefined) {
      args.reasoning_effort = reasoningSchema.parse(args.reasoning_effort);
    }

    const defaults = this.values(owner, host);
    const { task } = defaults;
    const profile = scalarText(args.worker_profile ?? task.worker_profile);
    const named = scalarText(args.provider);
    const model = scalarText(args.model);
    const owns = modelProvider(model, catalogs);

    if (named && owns && owns !== named) {
      throw new Error(
        `Model ${model} belongs to the ${owns} provider. Leave out provider or pass provider: ${owns}.`,
      );
    }

    const provider =
      args.provider ??
      taskProvider(defaults, { profile, model }, catalogs, this.providers());

    // Task choices win. Inheritance sentinels leave the saved defaults in control.
    const saved = resolveModelDefaults(
      defaults,
      { provider: scalarText(provider), profile },
      catalogs,
    );

    const reasoning =
      args.reasoning_effort === "default" ? undefined : args.reasoning_effort;

    return Object.assign({}, args, {
      model: splitModel(model).model || saved.model,
      reasoning_effort: reasoning ?? saved.reasoning_effort,
      provider,
      worker_profile: args.worker_profile ?? task.worker_profile,
      workspace_strategy: args.workspace_strategy ?? task.workspace_strategy,
      budget: {
        max_runtime_minutes: limit(task.budget.max_runtime_minutes),
        max_cost_usd: limit(task.budget.max_cost_usd),
        ...z.record(z.string(), z.unknown()).parse(args.budget ?? {}),
      },
    });
  }
}
