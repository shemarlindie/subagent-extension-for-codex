import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { git } from "./git.ts";

/** List the changes to discard. A crash confirmation is bound to the files the user reviewed. */
export async function worktreeChanges(
  workspace: string,
  identity: string,
  confirm: boolean,
): Promise<
  | { status: "uncommitted"; files: string[]; changes_version?: string }
  | undefined
> {
  const status = await git(workspace, [
    "status",
    "--porcelain",
    "-z",
    ...(confirm ? ["--untracked-files=all"] : []),
  ]);

  const entries = status.split("\0");
  const files: string[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    files.push(entry.slice(3));
    if (/[RC]/.test(entry.slice(0, 2))) i++;
  }

  if (!files.length) return;
  const dirty = { status: "uncommitted" as const, files };
  if (!confirm) return dirty;
  const version = createHash("sha256").update(identity).update(status);

  version.update(
    await git(workspace, ["diff", "--cached", "--raw", "--no-abbrev", "-z"]),
  );

  for (const file of files) {
    const info = await lstat(join(workspace, file), { bigint: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;

        return undefined;
      },
    );

    version.update(
      info
        ? [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(",")
        : "deleted",
    );
  }

  return { ...dirty, changes_version: version.digest("hex") };
}
