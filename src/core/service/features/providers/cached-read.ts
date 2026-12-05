import { logError } from "../../platform/logging/logger.ts";

const FIVE_MINUTES = 5 * 60_000;

export type CheckOptions = { refresh?: boolean; retryFailed?: boolean };

type Lifetime<T> = {
  ttl?: (value: T) => number;
  retryable?: (value: T) => boolean;
  failureEvent?: string;
  failureTtl?: number;
};

/** Coalesce reads of the same installation or workspace, measuring freshness from settlement. */
export class CachedRead<T> {
  private entry?: {
    key: readonly unknown[];
    result: Promise<T>;
    expires?: number;
    retryable?: boolean;
  };

  constructor(private lifetime: Lifetime<T>) {}

  /** Executable version probes stay current until the installed file changes. */
  static installation<T>(retryable: (value: T) => boolean) {
    return new CachedRead<T>({
      ttl: () => Infinity,
      failureTtl: Infinity,
      retryable,
    });
  }

  current(options: CheckOptions = {}, key: readonly unknown[] = []) {
    const entry = this.entry;

    if (
      !entry ||
      key.length !== entry.key.length ||
      key.some((v, i) => v !== entry.key[i])
    ) {
      return;
    }

    if (
      entry.expires === undefined ||
      (!options.refresh &&
        !(options.retryFailed && entry.retryable) &&
        Date.now() < entry.expires)
    ) {
      return entry.result;
    }

    return undefined;
  }

  get(
    read: () => Promise<T>,
    options: CheckOptions = {},
    key: readonly unknown[] = [],
  ) {
    const current = this.current(options, key);
    if (current) return current;
    const entry: NonNullable<typeof this.entry> = { key, result: read() };
    this.entry = entry;

    void entry.result.then(
      (value) => {
        entry.expires =
          Date.now() + (this.lifetime.ttl?.(value) ?? FIVE_MINUTES);

        entry.retryable = this.lifetime.retryable?.(value);
      },
      (error: unknown) => {
        entry.expires = Date.now() + (this.lifetime.failureTtl ?? FIVE_MINUTES);
        entry.retryable = true;

        if (this.lifetime.failureEvent) {
          logError(this.lifetime.failureEvent, error);
        }
      },
    );

    return entry.result;
  }
}
