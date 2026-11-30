import { logError } from "../../platform/logging/logger.ts";

/** How long a successful read is kept. */
export const READ_CACHE_MS = 5 * 60 * 1000;

/**
 * A read that runs once at a time and keeps its result until it expires. A
 * failure is remembered for 30 seconds, so polling doesn't relaunch a broken
 * runtime on every request.
 */
export class CachedRead<T> {
  private value?: { result: T; expires: number };
  private request?: Promise<T>;
  private failure?: { expires: number; error: Error };

  constructor(private failureEvent: string) {}

  get(read: () => Promise<{ result: T; expires: number }>): Promise<T> {
    if (this.value && this.value.expires > Date.now()) {
      return Promise.resolve(this.value.result);
    }

    if (this.request) return this.request;

    if (this.failure && this.failure.expires > Date.now()) {
      return Promise.reject(this.failure.error);
    }

    const request = read().then(
      (value) => {
        this.value = value;
        this.failure = undefined;

        return value.result;
      },
      (error: unknown) => {
        this.failure = {
          expires: Date.now() + 30000,
          error: error instanceof Error ? error : new Error(String(error)),
        };

        throw error;
      },
    );

    this.request = request;

    void request
      .finally(() => {
        this.request = undefined;
      })
      .catch((error: unknown) => {
        logError(this.failureEvent, error);
      });

    return request;
  }
}
