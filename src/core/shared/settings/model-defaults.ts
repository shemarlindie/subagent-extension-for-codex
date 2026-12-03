import {
  modelProvider,
  splitModel,
  type ModelCatalog,
} from "../providers/model-provider.ts";
import { roles } from "../tasks/model.ts";
import { scalarText } from "../text.ts";
import { settingAt } from "./setting-path.ts";

/**
 * A model scope's settings path: a provider (`models.providers.<id>`)
 * or a worker profile (`models.profiles.<id>`).
 */
export function modelScopePath(scope: string) {
  return (roles as readonly string[]).includes(scope)
    ? `models.profiles.${scope}`
    : `models.providers.${scope}`;
}

type ModelDefaultsScope = { provider?: string; profile?: string };

/** A worker profile's saved model, as saved: tagged, bare or blank. */
export const profileModel = (values: unknown, profile: string) =>
  scalarText(settingAt(values, `${modelScopePath(profile)}.model`));

/**
 * The enabled provider a profile's saved model belongs to, if it names one.
 * `catalogs` identify a bare model ID.
 */
export function profileProvider(
  values: unknown,
  profile: string,
  catalogs: ModelCatalog[],
  enabled: readonly string[],
) {
  const provider = modelProvider(profileModel(values, profile), catalogs);

  return provider && enabled.includes(provider) ? provider : undefined;
}

/**
 * Saved model and effort resolve separately through profile and provider
 * defaults. A profile's model applies only to the provider it belongs to,
 * and models come back without their provider tag. `catalogs` identify a
 * bare model ID.
 */
export function resolveModelDefaults(
  values: unknown,
  { provider, profile }: ModelDefaultsScope,
  catalogs: ModelCatalog[],
) {
  const saved = (scope: string | undefined, key: string) =>
    scope === undefined
      ? ""
      : scalarText(settingAt(values, `${modelScopePath(scope)}.${key}`));

  const fits = (value: string) => {
    const owner = modelProvider(value, catalogs);

    return !owner || owner === provider;
  };

  const model = (...scopes: (string | undefined)[]) => {
    const value = scopes
      .map((scope) => saved(scope, "model"))
      .find((item) => item && fits(item));

    return value && splitModel(value).model;
  };

  const effort = (...scopes: (string | undefined)[]) =>
    scopes
      .map((scope) => saved(scope, "reasoning_effort"))
      .find((value) => value && value !== "default");

  return {
    model: model(profile, provider),
    reasoning_effort: effort(profile, provider),
    providerModel: model(provider),
    providerReasoning: effort(provider),
  };
}
