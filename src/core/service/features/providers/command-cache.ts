import type { ProviderCommand } from "../../../shared/providers/types.ts";
import { CachedRead, READ_CACHE_MS } from "./cached-read.ts";

/** Share command discovery for tasks with the same workspace and settings. */
export class CommandCache {
  private reads = new Map<string, CachedRead<ProviderCommand[]>>();

  get(key: string, discover: () => Promise<ProviderCommand[]>) {
    let read = this.reads.get(key);

    if (!read) {
      read = new CachedRead("provider.commands_failed");
      this.reads.set(key, read);
    }

    return read.get(async () => ({
      result: await discover(),
      expires: Date.now() + READ_CACHE_MS,
    }));
  }
}
