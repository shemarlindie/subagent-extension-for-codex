import type { ProviderCommand } from "../../../shared/providers/types.ts";
import { CachedRead } from "./cached-read.ts";

/** Covers the workspaces in normal concurrent use. */
const MAX_KEYS = 32;

/**
 * Share command discovery for tasks with the same workspace and settings. Keeps
 * the most recently read keys, so lists for removed worktrees do not
 * accumulate. A dropped key's pending discovery still resolves for callers
 * already waiting on it.
 */
export class CommandCache {
  private reads = new Map<string, CachedRead<ProviderCommand[]>>();

  get(key: string, discover: () => Promise<ProviderCommand[]>) {
    const read =
      this.reads.get(key) ??
      new CachedRead({
        failureEvent: "provider.commands_failed",
        failureTtl: 30_000,
      });

    // Reinsert the key at the end, which marks it as the most recent.
    this.reads.delete(key);
    this.reads.set(key, read);

    // Map keeps insertion order, so the first key is the least recent.
    for (const oldest of this.reads.keys()) {
      if (this.reads.size <= MAX_KEYS) break;
      this.reads.delete(oldest);
    }

    return read.get(discover);
  }
}
