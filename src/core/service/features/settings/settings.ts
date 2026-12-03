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
  profileProvider,
  resolveModelDefaults,
} from "../../../shared/settings/model-defaults.ts";
import {
  modelScope,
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
  roles,
  type InputAuthority,
} from "../../../shared/tasks/model.ts";
import { scalarText } from "../../../shared/text.ts";
import { type Database } from "../../platform/database/database.ts";
import { checkStored, decodeStored } from "../../platform/database/decode.ts";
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

/** A task budget from a saved limit: its amount when on, otherwise no limit. */
const limit = ({ enabled, amount }: { enabled: boolean; amount: number }) =>
  enabled ? amount : null;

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
  defaults(): SettingsValues {
    return settingsDefaults(this.providers()[0]);
  }

  /** The owner's saved settings, with a provider that's still enabled. */
  values(owner: string): SettingsValues {
    const row = this.database.orm
      .select({ body: userSettings.body })
      .from(userSettings)
      .where(eq(userSettings.owner, owner))
      .get();

    if (!row) return this.defaults();

    const record = `settings for ${owner}`;

    const stored = decodeStored(z.looseObject({}), row.body, record);

    // Retired global defaults never migrate into provider or profile choices.
    if (
      stored.models &&
      typeof stored.models === "object" &&
      !Array.isArray(stored.models)
    ) {
      delete (stored.models as Record<string, unknown>).global;
    }

    const values = checkStored(settingsSchema(), stored, record);

    // A saved provider can disappear when the service configuration changes.
    if (!this.providers().includes(values.task.provider)) {
      values.task.provider = this.providers()[0];
    }

    return values;
  }

  // Enabled providers with model defaults. The others stay saved but hidden.
  private modelProviders(): string[] {
    return providerDefinitions()
      .map(({ id }) => id)
      .filter((provider) => this.providers().includes(provider));
  }

  private shown(values: SettingsValues) {
    const shown = this.modelProviders();

    const owners = providerSettingsFor(this.providers()).map(({ id }) => id);

    return {
      ...values,
      providers: Object.fromEntries(
        Object.entries(values.providers).filter(([id]) => owners.includes(id)),
      ),
      models: {
        ...values.models,
        providers: Object.fromEntries(
          Object.entries(values.models.providers).filter(([provider]) =>
            shown.includes(provider),
          ),
        ),
      },
    };
  }

  read(owner: string, catalogs: ScopeInput["catalogs"] = []) {
    const providers = this.providers();
    const modelProviders = this.modelProviders();

    catalogs = catalogs
      .filter((catalog) => providers.includes(catalog.provider))
      .map(({ provider, models, policy }) => ({ provider, models, policy }));

    // Agents update through this schema, so it lists what an update accepts.
    const schema = z.toJSONSchema(settingsPatchSchema()) as JsonSchema;
    jsonSchemaAt(schema, "task.provider").enum = providers;
    const providerModels = jsonSchemaAt(schema, "models.providers");
    const providerSettings = jsonSchemaAt(schema, "providers");
    const owners = providerSettingsFor(providers).map(({ id }) => id);

    for (const { id: provider } of providerDefinitions()) {
      if (!owners.includes(provider)) {
        delete providerSettings.properties?.[provider];
      }

      if (!modelProviders.includes(provider)) {
        delete providerModels.properties?.[provider];
      }
    }

    const values = this.shown(this.values(owner));
    const scopes = { values, providers, catalogs, modelProviders };

    const sections = settingsSections(scopes);

    // Agents read choices and notes from the schema; the panel reads sections,
    // whose intros explain the same chain from each section's side.
    const modelNote =
      "Blank inherits the next default: the task's worker profile, then its provider, then the provider's own default. A model chosen for a task overrides these.";

    const profileNote =
      "A profile model names its provider, as in claude:default or codex:<model>, and the profile's tasks run on that provider.";

    for (const scope of [...modelProviders, ...roles]) {
      const info = modelScope(scope, scopes);
      const modelField = jsonSchemaAt(schema, info.modelPath);
      const effortField = jsonSchemaAt(schema, info.effortPath);

      modelField.description = info.providerScope
        ? modelNote
        : `${modelNote} ${profileNote}`;

      if (info.modelChoices) {
        modelField.enum = info.modelChoices.map((option) => option.value);
      }

      effortField.enum = info.effortChoices.map((option) => option.value);

      effortField.description = [
        "Inherit uses the next level, like models.",
        info.levels === undefined
          ? "Reasoning support is unknown. The provider checks it when a task starts."
          : `Supported reasoning for ${info.provider} model ${info.effectiveModel}: ${info.levels.length ? info.levels.join(", ") : "provider runtime default only"}.`,
        !info.providerScope && "Applies to every provider.",
        info.unsupported && unsupportedEffortWarning,
      ]
        .filter(Boolean)
        .join(" ");
    }

    return settingsReadOutputSchema.parse({
      schema,
      values,
      defaults: this.shown(this.defaults()),
      sections,
      section_input: { providers, modelProviders, catalogs },
    });
  }

  update(owner: string, input: unknown, authority: InputAuthority = "user") {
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
    const body = JSON.stringify(
      settingsSchema().parse(
        mergeSettings(
          this.values(owner),
          z.record(z.string(), z.unknown()).parse(set),
        ),
      ),
    );

    this.database.orm
      .insert(userSettings)
      .values({ owner, body })
      .onConflictDoUpdate({ target: userSettings.owner, set: { body } })
      .run();

    this.changed(owner);

    return { values: this.shown(this.values(owner)) };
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
  taskInput(owner: string, input: unknown, catalogs: ModelCatalog[] = []) {
    const args = z.record(z.string(), z.unknown()).parse(input);

    if (args.model !== undefined) {
      args.model = modelNameSchema.parse(args.model);
    }

    if (args.reasoning_effort !== undefined) {
      args.reasoning_effort = reasoningSchema.parse(args.reasoning_effort);
    }

    const defaults = this.values(owner);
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
      (owns ||
        (model
          ? undefined
          : profileProvider(defaults, profile, catalogs, this.providers())) ||
        task.provider);

    // Task choices win. Inheritance sentinels leave the saved defaults in control.
    const saved = resolveModelDefaults(
      defaults,
      { provider: scalarText(provider), profile },
      catalogs,
    );

    const reasoning =
      args.reasoning_effort === "default" ? undefined : args.reasoning_effort;

    return {
      ...args,
      ...(args.provider_options
        ? { provider_options: args.provider_options }
        : {}),
      model: splitModel(model).model || saved.model,
      reasoning_effort: reasoning ?? saved.reasoning_effort,
      ...(args.approval_mode !== undefined
        ? { approval_mode: args.approval_mode }
        : {}),
      provider,
      worker_profile: args.worker_profile ?? task.worker_profile,
      workspace_strategy: args.workspace_strategy ?? task.workspace_strategy,
      budget: {
        max_runtime_minutes: limit(task.budget.max_runtime_minutes),
        max_cost_usd: limit(task.budget.max_cost_usd),
        ...z.record(z.string(), z.unknown()).parse(args.budget ?? {}),
      },
    };
  }
}
