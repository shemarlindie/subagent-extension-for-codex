import { realpath, stat } from "node:fs/promises";
import { join, normalize } from "node:path";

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
        branch: fields
          .find((field) => field.startsWith(prefix))
          ?.slice(prefix.length),
      },
    ];
  });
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
