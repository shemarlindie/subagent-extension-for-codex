import type { ProviderCommand } from "../../../shared/providers/types.ts";
import { LruCache } from "../../platform/lru-cache.ts";
import { CachedRead } from "./cached-read.ts";

/** Covers the workspaces in normal concurrent use. */
const MAX_KEYS = 32;

/**
 * Share command discovery for tasks with the same workspace and settings,
 * keeping only the most recently read keys.
 */
export class CommandCache {
  private reads = new LruCache<string, CachedRead<ProviderCommand[]>>(MAX_KEYS);

  get(key: string, discover: () => Promise<ProviderCommand[]>) {
    let read = this.reads.get(key);

    if (!read) {
      read = new CachedRead({
        failureEvent: "provider.commands_failed",
        failureTtl: 30_000,
      });

      this.reads.set(key, read);
    }

    return read.get(discover);
  }
}
