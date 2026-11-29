import type { ProviderMetadata } from "../../../core/shared/providers/metadata.ts";
import type {
  Capabilities,
  ModelChoice,
  ProviderPolicy,
  ProviderReadiness,
} from "../../../core/shared/providers/types.ts";

export type Worker = {
  provider: string;
  metadata?: ProviderMetadata;
  profiles: string[];
  models?: ModelChoice[];
  model_discovery_error?: string;
  policy?: ProviderPolicy;
  readiness?: ProviderReadiness;
  capabilities: Partial<Capabilities>;
};
