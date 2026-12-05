import { stat } from "node:fs/promises";

export type CheckOptions = { refresh?: boolean; retryFailed?: boolean };

/** The resolved file and its revision, including replacements at the same path. */
export async function fileIdentity(path: string) {
  const file = await stat(path, { bigint: true });

  return [path, file.dev, file.ino, file.size, file.ctimeNs].join("\0");
}

/** Share a probe until its installation changes or a caller requests another check. */
export class InstallationCheck<T> {
  private entry?: {
    identity: string;
    result: Promise<T>;
    retryable: boolean;
    pending: boolean;
  };

  get(
    identity: string,
    options: CheckOptions,
    probe: () => Promise<T>,
    retryable: (value: T) => boolean,
  ) {
    const cached = this.entry;

    if (
      cached?.identity === identity &&
      (cached.pending ||
        (!options.refresh && !(options.retryFailed && cached.retryable)))
    ) {
      return cached.result;
    }

    const entry = {
      identity,
      result: probe(),
      pending: true,
      retryable: false,
    };

    this.entry = entry;

    void entry.result.then(
      (value) => {
        entry.retryable = retryable(value);
        entry.pending = false;
      },
      () => {
        entry.retryable = true;
        entry.pending = false;
      },
    );

    return entry.result;
  }
}
