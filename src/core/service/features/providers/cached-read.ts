import { logError } from "../../platform/logging/logger.ts";

const FIVE_MINUTES = 5 * 60_000;

/** Coalesce reads, then measure freshness from settlement, including failures. */
export class CachedRead<T> {
  private result?: Promise<T>;
  private expires?: number;

  constructor(
    private failureEvent: string,
    private failureTtl = FIVE_MINUTES,
  ) {}

  /** A current read, including one that has not settled yet. */
  current() {
    if (this.expires === undefined || Date.now() < this.expires) {
      return this.result;
    }

    return undefined;
  }

  get(read: () => Promise<T>, refresh = false): Promise<T> {
    if (
      this.result &&
      (this.expires === undefined || (!refresh && Date.now() < this.expires))
    ) {
      return this.result;
    }

    this.expires = undefined;

    this.result = read().then(
      (value) => {
        this.expires = Date.now() + FIVE_MINUTES;

        return value;
      },
      (error: unknown) => {
        this.expires = Date.now() + this.failureTtl;
        logError(this.failureEvent, error);
        throw error;
      },
    );

    return this.result;
  }
}
