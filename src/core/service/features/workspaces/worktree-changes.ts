import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { git } from "./git.ts";

/** A deleted path can have a parent that was replaced by a file. */
async function worktreeEntry(path: string) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;

    return undefined;
  }
}

/** A removal confirmation covers the files visible to Git at review time. */
export async function worktreeChanges(
  workspace: string,
  identity: string,
  mode: "list" | "crash" | "project",
): Promise<
  | {
      status: "uncommitted";
      files: string[];
      untrackedFiles?: number;
      changes_version?: string;
    }
  | undefined
> {
  if (mode === "project") await checkSubmodules(workspace);

  const confirm = mode !== "list";

  const status = await git(workspace, [
    "status",
    "--porcelain",
    "-z",
    ...(mode === "project" ? ["--ignore-submodules=none"] : []),
    ...(confirm ? ["--untracked-files=all"] : []),
  ]);

  const entries = status.split("\0");
  const files: string[] = [];
  let untracked = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    files.push(entry.slice(3));
    if (entry.startsWith("??")) untracked++;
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
    // Git reports a nested repository as one directory, hiding edits inside it.
    if (mode === "project" && file.endsWith("/")) {
      throw new Error(
        `Review the nested repository before removing project tasks: ${join(workspace, file)}`,
      );
    }

    const info = await worktreeEntry(join(workspace, file));

    version.update(
      info
        ? [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(",")
        : "deleted",
    );
  }

  return {
    ...dirty,
    ...(mode === "project" && untracked && { untrackedFiles: untracked }),
    changes_version: version.digest("hex"),
  };
}

/** Git refuses a normal removal with initialized submodules. Never force past that check. */
async function checkSubmodules(workspace: string) {
  const modules = await git(workspace, ["rev-parse", "--git-path", "modules"]);
  const message = `Review and remove the task worktree with submodules separately: ${workspace}`;

  if (await worktreeEntry(resolve(workspace, modules.trimEnd()))) {
    throw new Error(message);
  }

  // A checkout cloned directly into a gitlink can have its own .git directory.
  const index = await git(workspace, ["ls-files", "--stage", "-z"]);

  for (const entry of index.split("\0")) {
    if (!entry.startsWith("160000 ")) continue;
    const path = entry.slice(entry.indexOf("\t") + 1);

    if (await worktreeEntry(join(workspace, path, ".git"))) {
      throw new Error(message);
    }
  }
}
