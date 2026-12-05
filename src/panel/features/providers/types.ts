import type { ProviderMetadata } from "../../../core/shared/providers/metadata.ts";
import type {
  Capabilities,
  WorkerStatus,
} from "../../../core/shared/providers/types.ts";

export type Worker = WorkerStatus & {
  provider: string;
  metadata?: ProviderMetadata;
  profiles: string[];
  capabilities: Partial<Capabilities>;
};
