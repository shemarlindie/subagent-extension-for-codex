import type {
  ModelChoice,
  ProviderPolicy,
  ProviderReadiness,
} from "../../../../shared/providers/types.ts";
import type { SettingsValues } from "../../../../shared/settings/settings-schema.ts";
import type { Provider } from "../../providers/types.ts";

export type CatalogRead = "read" | "omit" | "refresh";

type WorkerStatus = {
  readiness?: ProviderReadiness;
  models?: ModelChoice[];
  policy?: ProviderPolicy;
  model_discovery_error?: string;
};

/**
 * A worker with what its provider reports now: readiness, and the models and
 * policy in `repository`, an approved project folder, or outside any project.
 */
export async function workerStatus<W extends object>(
  worker: W,
  provider: Provider,
  settings: SettingsValues,
  repository?: string,
  catalog: CatalogRead = "read",
): Promise<W & WorkerStatus> {
  const readiness = await provider.readiness?.(
    {
      retryFailed: catalog === "refresh",
    },
    repository,
  );

  const known = readiness ? { ...worker, readiness } : worker;

  // Model discovery launches the runtime, so it waits until that is ready.
  if (catalog === "omit" || !provider.models || readiness?.ready === false) {
    return known;
  }

  const models = await provider
    .models(settings, repository, catalog === "refresh")
    .catch(() => undefined);

  const policy = await provider
    .policy?.(settings, repository)
    .catch(() => undefined);

  return {
    ...known,
    ...(models
      ? { models }
      : {
          model_discovery_error:
            "Model discovery unavailable; enter a model ID or retry later.",
        }),
    ...(policy && { policy }),
  };
}
