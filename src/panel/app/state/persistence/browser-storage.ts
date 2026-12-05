/** Browser storage can be full or disabled. In-memory panel state still works. */
export function readString(storage: Storage | undefined, key: string) {
  try {
    return storage?.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeString(
  storage: Storage | undefined,
  key: string,
  text?: string,
) {
  try {
    if (text) storage?.setItem(key, text);
    else storage?.removeItem(key);
  } catch {
    // The value remains available for this session.
  }
}

/** Debounces one input's save. Passing no write cancels it, and flush saves before teardown. */
export function deferredSave() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: (() => void) | undefined;

  const flush = () => {
    clearTimeout(timer);
    const write = pending;
    pending = undefined;
    write?.();
  };

  return {
    schedule(write?: () => void) {
      clearTimeout(timer);
      pending = write;
      if (write) timer = setTimeout(flush, 250);
    },
    flush,
  };
}
