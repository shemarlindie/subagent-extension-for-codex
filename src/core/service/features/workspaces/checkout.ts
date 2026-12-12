import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, normalize, resolve } from "node:path";

import { maxPathLength } from "../../../shared/filesystem/path-limit.ts";
import { git } from "./git.ts";

/** Only a missing path qualifies for cleanup. Permission and Git errors don't. */
export async function missingCheckout(repository: string) {
  try {
    await stat(repository);

    return false;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    return code === "ENOENT" || code === "ENOTDIR";
  }
}

/** Git lists the main worktree first, including the bare root of a bare repository. */
export async function gitWorktrees(repository: string) {
  const listing = await git(
    repository,
    ["worktree", "list", "--porcelain", "-z"],
    undefined,
    undefined,
    5000,
  );

  const prefix = "branch refs/heads/";

  return listing.split("\0\0").flatMap((entry) => {
    const [line, ...fields] = entry.split("\0");
    if (!line?.startsWith("worktree ")) return [];

    return [
      {
        path: normalize(line.slice("worktree ".length)),
        hasCommit: fields.some(
          (field) => field.startsWith("HEAD ") && !/^HEAD 0+$/.test(field),
        ),
        branch: fields
          .find((field) => field.startsWith(prefix))
          ?.slice(prefix.length),
      },
    ];
  });
}

/** A Git worktree add or removal changes this directory before the panel cache expires. */
export async function worktreesChangedAt(main: string) {
  return (await stat(join(main, ".git", "worktrees")).catch(() => undefined))
    ?.mtimeMs;
}

/** Git stores one path per pointer. Ignore devices, symlinks and oversized files. */
async function gitPointer(path: string) {
  const file = await lstat(path);
  if (!file.isFile() || file.size > 4 * maxPathLength) return;

  return (await readFile(path, "utf8")).replace(/\r?\n$/, "");
}

/**
 * Match both directions before running Git in a candidate folder. A stale
 * listing can survive a move or a .git file copied from a sibling worktree.
 */
export async function worktreeMain(repository: string, approved: string[]) {
  const file = join(repository, ".git");
  const pointer = await gitPointer(file);
  if (!pointer?.startsWith("gitdir: ")) return;

  const admin = await realpath(
    resolve(repository, pointer.slice("gitdir: ".length)),
  );

  const main = approved.find(
    (root) => dirname(admin) === join(root, ".git", "worktrees"),
  );

  if (!main) return;

  const back = await gitPointer(join(admin, "gitdir"));
  const common = await gitPointer(join(admin, "commondir"));

  if (
    back &&
    common &&
    resolve(admin, back) === file &&
    resolve(admin, common) === join(main, ".git")
  ) {
    return main;
  }

  return undefined;
}

/** Verify the canonical main from its own side. Ignore stale or redirected entries. */
export async function listedWorktrees(main: string) {
  if ((await realpath(main)) !== main) return [];
  const [first, ...linked] = await gitWorktrees(main);

  return first?.path === main ? linked : [];
}

/** Display identity only. A failed probe leaves a task under its own folder. */
export async function linkedCheckout(
  repository: string,
): Promise<{ project?: string; checkout_branch?: string }> {
  try {
    // Linked checkouts use a .git file. Avoid a Git process for ordinary roots.
    if (!(await stat(join(repository, ".git"))).isFile()) return {};
    const entries = await gitWorktrees(repository);
    const first = entries[0];
    if (!first) return {};
    const project = await realpath(first.path);
    if (project === repository) return {};

    // Git may have recorded a checkout through a symlink.
    let current = entries.find((entry) => entry.path === repository);

    if (!current) {
      for (const entry of entries) {
        if (
          (await realpath(entry.path).catch(() => undefined)) === repository
        ) {
          current = entry;
          break;
        }
      }
    }

    if (current) {
      return {
        project,
        ...(current.branch && { checkout_branch: current.branch }),
      };
    }
  } catch {
    // Plain folders and unreadable Git metadata have no verified link.
  }

  return {};
}
