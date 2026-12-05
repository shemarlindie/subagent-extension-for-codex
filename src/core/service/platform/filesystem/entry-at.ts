import { lstat } from "node:fs/promises";

/** Read the directory entry itself, including a dangling symlink. */
export async function entryAt(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
