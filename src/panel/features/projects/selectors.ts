import {
  MAX_MISSING_CHECKOUTS,
  MISSING_CHECKOUTS,
  projectKey,
} from "../../../core/shared/projects/project-key.ts";
import type { GitState } from "../../../core/shared/tasks/model.ts";
import { shellQuote } from "../../../core/shared/text.ts";
import type { Snapshot } from "../../app/state/types.ts";
import type { Project } from "./types.ts";

/** Registered folders, their linked checkouts and the next batch to review. */
export function managedProjects(projects: Project[]) {
  const registered = projects.filter((row) => !row.inherited);

  const inherited = Map.groupBy(
    projects.filter((row) => row.inherited),
    (row) => row.project,
  );

  const missing = registered.filter((row) => row.missing);

  return {
    registered,
    inherited,
    missing: {
      count: missing.length,
      message:
        missing.length === 1
          ? "1 project folder is missing"
          : `${missing.length} project folders are missing`,
      repositories: missing
        .slice(0, MAX_MISSING_CHECKOUTS)
        .map((row) => row.repository),
    },
  };
}

export function projectDisplayName(
  project: Pick<Project, "name" | "repository">,
) {
  const pathName = project.repository.split(/[\\/]/).filter(Boolean).at(-1);

  return project.name || pathName || project.repository;
}

/** Folder trust requires an individual registration, even for a linked checkout. */
export function registeredRepository(projects: Project[], repository: string) {
  return projects.some(
    (row) =>
      !row.inherited &&
      row.repository === repository &&
      row.kind === "repository",
  );
}

/** Presentation of canonical registry paths; the service still validates access. */
export function projectApproved(projects: Project[], repository: string) {
  return projects.some(
    (project) =>
      project.repository === repository ||
      (project.kind === "parent" &&
        repository.startsWith(`${project.repository.replace(/\/$/, "")}/`)),
  );
}

/** Pick one target per group. Prefer the main checkout when it is registered. */
export function projectChoices({
  projects,
  repository,
  project,
}: Pick<Snapshot, "projects" | "repository" | "project">) {
  const groups = new Map<string, Project>();

  for (const row of projects) {
    if (row.kind !== "repository" || row.missing) continue;
    const key = projectKey(row);
    if (!groups.has(key) || row.repository === key) groups.set(key, row);
  }

  // A parent approval can supply the current checkout without a registry row.
  if (repository && !groups.has(project ?? repository)) {
    groups.set(project ?? repository, {
      repository,
      project,
      kind: "repository",
    });
  }

  return groups;
}

/** A checkout's custom name belongs only to its own registration. */
export function projectGroupName(key: string, target?: Project) {
  if (key === MISSING_CHECKOUTS) return "Missing checkouts";

  return projectDisplayName(
    target?.repository === key ? target : { repository: key },
  );
}

/** Name the current scope even when only a linked checkout is registered. */
export function projectScopeName(key: string | undefined, projects: Project[]) {
  if (!key) return "All projects";
  const main = projects.find((row) => row.repository === key);

  return projectGroupName(key, main);
}

/** Whether a project's tasks must run in place, because worktrees need a commit. */
export const runsInPlace = (git?: GitState) =>
  git === "none" || git === "no_commits";

/** The short tag for a project without a commit. */
export function gitTag(git?: GitState) {
  if (git === "none") return "No Git";

  return git === "no_commits" ? "No commits" : undefined;
}

/** A POSIX command to copy, so it can't set up whichever folder is current. */
export const gitInitCommand = (folder: string) =>
  `git init ${shellQuote(folder)}`;

/** A project's path for a menu, with its tag when it has one. */
export function projectPathLabel(project: Project) {
  const tag = gitTag(project.git);

  return tag ? `${project.repository} · ${tag}` : project.repository;
}

/** Detached checkouts and older tasks have no launch branch. Use enough of the path to tell them apart. */
export function checkoutLabel(item: {
  repository: string;
  project?: string | null;
  checkout_branch?: string;
}) {
  if (item.project === undefined || item.project === item.repository) return;
  if (item.checkout_branch) return item.checkout_branch;
  const parts = item.repository.split(/[\\/]/).filter(Boolean);
  const folder = parts.at(-1);

  return item.project && folder !== item.project.split(/[\\/]/).at(-1)
    ? folder
    : parts.slice(-2).join("/");
}

export function worktreeCount(count: number) {
  return count + (count === 1 ? " linked worktree" : " linked worktrees");
}

export function checkoutName(
  row: Pick<Project, "repository" | "name" | "project" | "checkout_branch">,
) {
  const label = checkoutLabel(row);
  const name = projectDisplayName(row);

  return label && label !== name ? name + " · " + label : name;
}
