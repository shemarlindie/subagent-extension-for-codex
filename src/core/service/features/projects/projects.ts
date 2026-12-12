import { realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute } from "node:path";

import { eq, inArray } from "drizzle-orm";

import type { GitState } from "../../../shared/tasks/model.ts";
import { type Database } from "../../platform/database/database.ts";
import { dataDirectory } from "../../platform/service/environment.ts";
import {
  linkedCheckout,
  listedWorktrees,
  missingCheckout,
  worktreeMain,
  worktreesChangedAt,
} from "../workspaces/checkout.ts";
import { gitState, gitWorkTreeRoot } from "../workspaces/git.ts";
import {
  accessibleRealpath,
  within,
  type Workspaces,
} from "../workspaces/workspace.ts";
import { projectRoots } from "./schema.ts";

const realpathOrSame = (path: string) => realpath(path).catch(() => path);

/**
 * Rejects folders that would expose the admin token or a user's whole account.
 * A Git root has its own rules, since it is rarely chosen by accident.
 */
export async function assertPlainFolderAllowed(folder: string) {
  const home = await realpathOrSame(homedir());

  if (dirname(folder) === folder || within(folder, home)) {
    throw new Error(
      `${folder} is too broad to add. Choose a more specific folder.`,
    );
  }

  const data = await realpathOrSame(dataDirectory());

  if (within(folder, data) || within(data, folder)) {
    throw new Error(
      `${folder} includes this extension's own data. Choose a different folder.`,
    );
  }
}

/** Resolve a registered project or, for a standalone worker, its configured roots. */
export function projectRepository(
  { projects, workspaces }: { projects?: Projects; workspaces: Workspaces },
  path: string,
) {
  return projects ? projects.resolve(path) : workspaces.repository(path);
}

type CheckoutState = Awaited<ReturnType<typeof linkedCheckout>> & {
  git?: GitState;
  missing?: true;
};

type ProjectTarget = CheckoutState & {
  repository: string;
  name: string;
  kind: string;
  inherited?: true;
};

async function checkoutState(repository: string): Promise<CheckoutState> {
  if (await missingCheckout(repository)) return { missing: true };
  const git = await gitState(repository).catch(() => undefined);
  if (!git) return {};

  return git === "none"
    ? { git }
    : { git, ...(await linkedCheckout(repository)) };
}

const GIT_STATE_REUSE_MS = 10_000;

/** Saved approvals and the Git checkouts they cover. Task arguments never grant access. */
export class Projects {
  private gitStates = new Map<
    string,
    {
      state: CheckoutState;
      worktrees: ProjectTarget[];
      changedAt?: number;
      readAt: number;
    }
  >();

  /** `onChange` hears each committed registration, rename and removal. */
  constructor(
    private database: Database,
    private workspaces: Workspaces,
    private onChange: () => void = () => {},
  ) {
    this.refresh();
  }

  private refresh() {
    const roots = this.database.orm
      .select()
      .from(projectRoots)
      .orderBy(projectRoots.path)
      .all();

    this.workspaces.allowedRoots = roots.map((r) => r.path);

    this.workspaces.exactRoots = roots
      .filter((r) => r.kind === "repository")
      .map((r) => r.path);

    return roots;
  }

  async register(path: string, kind: "repository" | "parent" = "repository") {
    if (!isAbsolute(path)) {
      throw new Error("Registration requires an absolute path");
    }

    const actual = await accessibleRealpath(path);

    if (!(await stat(actual)).isDirectory()) {
      throw new Error("Project root must be a directory");
    }

    if (kind === "repository") {
      const root = await gitWorkTreeRoot(actual);

      if (root === undefined) {
        await assertPlainFolderAllowed(actual);
      } else if (root !== actual) {
        throw new Error(
          `${actual} is inside the Git repository ${root}. Add ${root} instead.`,
        );
      }
    }

    this.database.orm
      .insert(projectRoots)
      .values({ path: actual, kind })
      .onConflictDoUpdate({ target: projectRoots.path, set: { kind } })
      .run();

    this.gitStates.delete(actual);
    this.refresh();
    this.onChange();

    return { repository: actual, kind };
  }

  list() {
    return this.refresh().map((r) => ({
      repository: r.path,
      name: r.name ?? basename(r.path),
      kind: r.kind,
    }));
  }

  /**
   * The list with each project's Git state. A failed probe omits `git`. The
   * panel reads this on every refresh, so a recent answer is reused. Task starts
   * always read the folder.
   */
  async listWithGit() {
    const rows = await Promise.all(
      this.list().map(async (project) => {
        if (project.kind !== "repository") return [project];

        const { state, worktrees } = await this.recentGitState(
          project.repository,
        );

        return [{ ...project, ...state }, ...worktrees];
      }),
    );

    return this.withKnownGit(rows.flat());
  }

  /** A removed main checkout cannot supply inherited targets to an older read. */
  withKnownGit(known: ProjectTarget[]): ProjectTarget[] {
    const states = new Map(
      known.filter((row) => !row.inherited).map((row) => [row.repository, row]),
    );

    const registered = this.list();
    const roots = new Map(registered.map((row) => [row.repository, row.kind]));

    const rows: ProjectTarget[] = registered.map((project) => ({
      ...(project.kind === "repository" && states.get(project.repository)),
      ...project,
    }));

    for (const row of known) {
      if (
        row.inherited &&
        row.project &&
        roots.get(row.project) === "repository" &&
        !roots.has(row.repository)
      ) {
        rows.push(row);
      }
    }

    return rows;
  }

  private async recentGitState(repository: string) {
    const recent = this.gitStates.get(repository);
    const changedAt = await worktreesChangedAt(repository);

    if (
      recent &&
      recent.changedAt === changedAt &&
      Date.now() - recent.readAt < GIT_STATE_REUSE_MS
    ) {
      return recent;
    }

    const state = await checkoutState(repository);
    const worktrees: ProjectTarget[] = [];

    if (
      changedAt !== undefined &&
      state.git &&
      state.git !== "none" &&
      !state.project
    ) {
      const links = await listedWorktrees(repository).catch(() => []);

      for (const { path, branch, hasCommit } of links) {
        if (within(this.workspaces.root, path)) continue;

        try {
          if ((await realpath(path)) !== path) continue;
          await assertPlainFolderAllowed(path);
          if (!(await worktreeMain(path, [repository]))) continue;
        } catch {
          continue;
        }

        worktrees.push({
          repository: path,
          project: repository,
          ...(branch && { checkout_branch: branch }),
          name: basename(path),
          kind: "repository",
          inherited: true,
          git: hasCommit ? "ready" : "no_commits",
        });
      }
    }

    const entry = { state, worktrees, changedAt, readAt: Date.now() };
    this.gitStates.set(repository, entry);

    return entry;
  }

  private registered(wanted: Set<string>) {
    return this.refresh()
      .filter((row) => row.kind === "repository" && wanted.has(row.path))
      .map((row) => row.path);
  }

  /** A destructive review covers the entire set. Never silently shrink it. */
  async missingRegistrations(paths: string[], requireAll: boolean) {
    const missing = new Set<string>();

    await Promise.all(
      this.registered(new Set(paths)).map(async (path) => {
        if (await missingCheckout(path)) missing.add(path);
      }),
    );

    if (requireAll && this.registered(missing).length !== paths.length) {
      throw new Error(
        "A folder returned or its approval changed. Review missing folders again.",
      );
    }

    return missing;
  }

  /** Recheck the reviewed set. Delete only exact repository keys, never parent grants. */
  async removeMissing(
    paths: string[],
    requireAll: boolean,
    beforeRemove?: (repositories: string[]) => void,
  ) {
    const missing = await this.missingRegistrations(paths, requireAll);

    const removed = this.database.transaction(() => {
      // An approval can change while the filesystem checks run.
      const keys = this.registered(missing);

      if (requireAll && keys.length !== paths.length) {
        throw new Error(
          "Project approvals changed. Review missing folders again.",
        );
      }

      beforeRemove?.(keys);

      if (keys.length) {
        this.database.orm
          .delete(projectRoots)
          .where(inArray(projectRoots.path, keys))
          .run();
      }

      return keys;
    });

    this.gitStates.clear();
    this.refresh();
    if (removed.length) this.onChange();

    return { removed };
  }

  rename(repository: string, name: string) {
    const trimmed = name.trim();

    if (!trimmed || trimmed.length > 200) {
      throw new Error("Project name must contain 1 to 200 characters");
    }

    const result = this.database.orm
      .update(projectRoots)
      .set({ name: trimmed })
      .where(eq(projectRoots.path, repository))
      .run();

    if (!result.changes) throw new Error("Project is no longer registered");
    this.onChange();

    return { repository, name: trimmed };
  }

  /**
   * Registry identity is used directly so missing directories can still be
   * removed. Another spelling of a saved root, such as a symlink, removes the
   * root it resolves to, so a removal never leaves the approval in place.
   * Removing a root that is already gone succeeds.
   * Exact removal keeps a changed symlink from redirecting a reviewed saved key.
   */
  remove(repository: string, exact = false) {
    this.gitStates.clear();

    const deleted = (path: string) =>
      this.database.orm
        .delete(projectRoots)
        .where(eq(projectRoots.path, path))
        .run().changes;

    if (!deleted(repository) && !exact) {
      try {
        deleted(realpathSync(repository));
      } catch {}
    }

    this.refresh();
    this.onChange();

    return { repository };
  }

  /** Folder trust requires an individual registration at the canonical path. */
  assertRegisteredRepository(path: string, canonical = path) {
    if (
      path !== canonical ||
      !this.refresh().some(
        (row) => row.path === path && row.kind === "repository",
      )
    ) {
      throw new Error(
        "Choose an individually registered project in Manage projects.",
      );
    }
  }

  /** Read saved approvals again inside the write transaction to catch revocation. */
  private assertApproved(actual: string, inheritedFrom?: string) {
    const approved = this.refresh().some((root) =>
      root.kind === "repository"
        ? root.path === actual || root.path === inheritedFrom
        : within(root.path, actual),
    );

    if (!approved) {
      throw new Error(
        "Repository outside allowed roots (register this repository or approve its parent)",
      );
    }
  }

  async resolve(path: string) {
    return (await this.access(path)).repository;
  }

  /** Only a freshly verified link can supply a main checkout for the recheck. */
  async access(path: string) {
    if (!isAbsolute(path)) throw new Error("Use an absolute repository path");
    this.refresh();

    const { repository, inheritedFrom } = await this.workspaces.access(path);

    if (inheritedFrom) await assertPlainFolderAllowed(repository);
    const check = () => this.assertApproved(repository, inheritedFrom);
    check();

    return { repository, inheritedFrom, check };
  }
}
