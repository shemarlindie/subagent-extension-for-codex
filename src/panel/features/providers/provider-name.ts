import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import type { Worker } from "./types.ts";

/** The provider's display name, or its id before its worker reports one. */
export function providerName(provider: string, workers: Worker[]) {
  return (
    providerMetadata(
      provider,
      workers.find((worker) => worker.provider === provider)?.metadata,
    )?.displayName ?? provider
  );
}
