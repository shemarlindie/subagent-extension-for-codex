import { providerMetadata } from "../providers/metadata.ts";
import {
  modelProvider,
  splitModel,
  taggedModel,
} from "../providers/model-provider.ts";
import {
  aboveEffortCap,
  effortCap,
  managedEffort,
  modelAllowed,
  modelName,
  resolvedModel,
  runtimeDefault,
  withEffortCap,
} from "../providers/policy.ts";
import type { ModelChoice, ProviderPolicy } from "../providers/types.ts";
import { reasoningLevels } from "../tasks/reasoning.ts";
import { scalarText, titleCase } from "../text.ts";
import type { SettingOption } from "./document-contract.ts";
import {
  modelScopePath,
  profileProvider,
  resolveModelDefaults,
} from "./model-defaults.ts";
import { settingAt } from "./setting-path.ts";

type Catalog = {
  provider: string;
  models?: ModelChoice[];
  policy?: ProviderPolicy;
};

export interface ScopeInput {
  values: unknown;
  providers: string[];
  catalogs: Catalog[];
  modelProviders?: string[];
}

/**
 * What a scope's Inherit lands on: a profile's provider setting, then the
 * runtime default. Reasoning falls back to `modelEffort`, the level the model
 * the scope runs has by default, and only a level the model supports.
 */
function inherited(
  values: unknown,
  scope: { provider: string; providerScope: boolean },
  catalog: Catalog | undefined,
  modelEffort: string | undefined,
  levels: readonly string[] | undefined,
) {
  // Provider scopes inherit the runtime default.
  const parent = resolveModelDefaults(
    values,
    scope.providerScope ? {} : { provider: scope.provider },
    [],
  );

  const models = catalog?.models ?? [];
  const runtime = runtimeDefault(models);

  const fits = (level: string | undefined) =>
    level && (!levels || levels.includes(level)) ? level : undefined;

  return {
    model: parent.model ? modelName(models, parent.model) : runtime.model,
    effort: fits(parent.reasoning_effort) ?? fits(modelEffort),
  };
}

const modelOption = (
  model: ModelChoice,
  value: string,
  group?: string,
): SettingOption => ({
  value,
  label: model.displayName,
  description: model.description || undefined,
  ...(group ? { group } : {}),
});

/**
 * A profile's model choices: every provider's models, tagged with their
 * provider and listed under its name. A bare saved ID stays the value of the
 * option it matches, so that option shows as selected. One that several
 * providers list, such as `default`, matches on `provider`, where it runs.
 */
function profileChoices(catalogs: Catalog[], saved: string, provider: string) {
  const owner = splitModel(saved).provider
    ? undefined
    : (modelProvider(saved, catalogs) ?? provider);

  const models = catalogs.find(({ provider }) => provider === owner)?.models;

  const match =
    models?.find((model) => model.value === saved) ??
    models?.find(
      (model) => model.value !== "default" && model.resolvedModel === saved,
    );

  return catalogs.flatMap(({ provider, models = [] }) => {
    const group =
      providerMetadata(provider)?.displayName ?? titleCase(provider);

    return models.map((model) =>
      modelOption(
        model,
        model === match ? saved : taggedModel(provider, model.value),
        group,
      ),
    );
  });
}

/**
 * A scope's model menu, led by Inherit. A provider's lists its own catalog,
 * and a profile's lists every provider's. Saved choices stay selectable even
 * when no catalog lists them.
 */
function modelChoices(
  choices: SettingOption[],
  saved: string,
  inherits: string | undefined,
) {
  if (!choices.length) return undefined;

  return [
    { value: "", label: inherits ? `Inherit (${inherits})` : "Inherit" },
    ...choices,
    ...(saved && !choices.some((option) => option.value === saved)
      ? [{ value: saved, label: saved }]
      : []),
  ];
}

/**
 * Whether managed policy excludes a saved model. A profile model that belongs
 * to another provider doesn't apply here, so this provider's policy can't
 * exclude it.
 */
function savedModelExcluded(
  saved: string,
  provider: string,
  catalog: Catalog | undefined,
  catalogs: Catalog[],
) {
  const owner = modelProvider(saved, catalogs);

  return (
    (!owner || owner === provider) &&
    !modelAllowed(
      catalog?.policy,
      catalog?.models ?? [],
      splitModel(saved).model,
    )
  );
}

/**
 * One model/effort scope: its choices, and the effort levels its effective
 * model supports (undefined when unknown).
 */
export function modelScope(
  scope: string,
  { values, providers, catalogs }: ScopeInput,
) {
  const scopePath = modelScopePath(scope);
  const modelPath = `${scopePath}.model`;
  const effortPath = `${scopePath}.reasoning_effort`;
  const providerScope = providers.includes(scope);

  // A profile runs on the provider its model belongs to, else the default.
  const provider = providerScope
    ? scope
    : (profileProvider(values, scope, catalogs, providers) ??
      scalarText(settingAt(values, "task.provider")));

  const saved = scalarText(settingAt(values, modelPath));
  const savedEffort = scalarText(settingAt(values, effortPath), "default");

  // The model this scope's tasks run: its own, then the scopes it inherits.
  const chain = { provider, profile: providerScope ? undefined : scope };

  const catalog = catalogs.find((item) => item.provider === provider);

  // Default uses the model set by managed policy, if any.
  const effectiveModel =
    resolveModelDefaults(values, chain, catalogs).model ?? "default";

  const metadata = catalog?.models?.find(
    (model) => model.value === effectiveModel,
  );

  const levels =
    metadata?.supportsEffort === false ? [] : metadata?.supportedEffortLevels;

  const runs = resolvedModel(catalog?.models ?? [], effectiveModel);
  const cap = effortCap(catalog?.policy, runs);

  // The model's own default includes the managed default, which covers an unlisted model.
  const inherits = inherited(
    values,
    { provider, providerScope },
    catalog,
    metadata?.resolvedEffort ?? managedEffort(catalog?.policy, runs),
    levels,
  );

  const choices = providerScope
    ? (catalog?.models ?? []).map((model) => modelOption(model, model.value))
    : profileChoices(catalogs, saved, provider);

  return {
    modelPath,
    effortPath,
    provider,
    providerScope,
    effectiveModel,
    levels,
    modelChoices: modelChoices(choices, saved, inherits.model),
    modelExcluded: savedModelExcluded(saved, provider, catalog, catalogs),
    ...effortScope(levels, providerScope, savedEffort, cap, inherits.effort),
  };
}

/**
 * A scope's effort choices: a provider's offers the levels its model
 * supports, when known, and others offer all of them. Levels above the
 * policy cap are locked, and Inherit names the level it lands on.
 */
function effortScope(
  levels: readonly string[] | undefined,
  providerScope: boolean,
  savedEffort: string,
  cap: string | undefined,
  inherited: string | undefined,
) {
  const choices =
    providerScope && levels
      ? [
          ...new Set([
            ...levels,
            ...(savedEffort === "default" ? [] : [savedEffort]),
          ]),
        ]
      : [...reasoningLevels];

  const unsupported =
    levels !== undefined &&
    savedEffort !== "default" &&
    !levels.includes(savedEffort);

  return {
    effortChoices: withEffortCap(
      [
        {
          value: "default",
          label: inherited ? `Inherit (${titleCase(inherited)})` : "Inherit",
        },
        ...choices.map((level) => ({ value: level, label: level })),
      ],
      cap,
    ),
    // Claude Code lowers a saved effort above the cap. A start skips one the
    // model can't run, so only that warning applies.
    effortLowered:
      !unsupported && aboveEffortCap(savedEffort, cap) ? cap : undefined,
    unsupported,
  };
}
