/** Bound an operation and release its timer when it settles. */
export async function within<T>(
  operation: Promise<T>,
  message: string,
  ms = 10_000,
  onTimeout?: () => void,
) {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          onTimeout?.();
          reject(new Error(message));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
