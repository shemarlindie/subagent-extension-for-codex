/** Bound native control requests and retirement even when a worker stops answering. */
export async function within<T>(
  operation: Promise<T>,
  message: string,
  ms = 10_000,
) {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
