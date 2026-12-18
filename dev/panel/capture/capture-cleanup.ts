import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function withCleanup<T>(
  run: () => Promise<T>,
  cleanup: () => Promise<unknown>,
): Promise<T> {
  let result: T;

  try {
    result = await run();
  } catch (error) {
    try {
      await cleanup();
    } catch {
      // A closed page can also reject cleanup. Keep the first failure.
    }

    throw error;
  }

  await cleanup();

  return result;
}

/** Remove intermediate capture files even if the run fails. */
export async function withTempDir<T>(
  prefix: string,
  run: (dir: string) => Promise<T>,
  parent = tmpdir(),
) {
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(join(parent, prefix));

  return withCleanup(
    () => run(dir),
    () => rm(dir, { recursive: true, force: true }),
  );
}
