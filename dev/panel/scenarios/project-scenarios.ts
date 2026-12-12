import type { Task } from "../../../src/core/shared/tasks/model.ts";
import type { Project } from "../../../src/panel/features/projects/types.ts";
import {
  docsSite,
  mobileApp,
  mobileTrees,
  notesFolder,
  previewProjects,
  sketchFolder,
  taskBase,
  timestamps,
} from "./scenario-context.ts";
import type { PreviewOptions } from "./tools.ts";

// Projects of uneven sizes, so All projects shows long groups stopping at
// "Show more" beside short ones. Their own thread keeps dev-thread unchanged.
const PROJECTS_THREAD = "projects-thread";

const project = (
  {
    repository,
    project: group,
    checkout_branch,
  }: Pick<Task, "repository" | "project" | "checkout_branch">,
  id: string,
  title: string,
  status: Task["status"],
  start: number,
) =>
  ({
    ...taskBase,
    id,
    title,
    description: title,
    repository,
    project: group,
    checkout_branch,
    conversation_id: PROJECTS_THREAD,
    status,
    runtime_ms: status === "queued" ? 0 : 60000,
    ...timestamps(start, 1),
  }) satisfies Task;

export const projectTasks: Task[] = [
  project(mobileApp, "preview-mobile-1", "Add offline sync", "completed", 30),
  project(
    mobileApp,
    "preview-mobile-2",
    "Fix the login crash on Android",
    "failed",
    31,
  ),
  {
    ...project(
      {
        ...mobileTrees.retired,
        project: mobileApp.repository,
        checkout_branch: "perf/bundle",
      },
      "preview-mobile-3",
      "Trim the app bundle",
      "completed",
      32,
    ),
    workspace: "/demo/tasks/bundle",
    branch: "task/bundle",
  },
  project(
    mobileTrees.detached,
    "preview-mobile-4",
    "Update push notification copy",
    "completed",
    33,
  ),
  project(
    mobileTrees.short,
    "preview-mobile-5",
    "Migrate to the new navigation API",
    "completed",
    34,
  ),
  project(
    mobileApp,
    "preview-mobile-6",
    "Profile cold start time",
    "completed",
    35,
  ),
  project(
    mobileTrees.ios,
    "preview-mobile-7",
    "Review restored navigation on iOS after reopening the app",
    "queued",
    36,
  ),
  project(
    mobileTrees.android,
    "preview-mobile-8",
    "Restore the last selected tab when Android restarts after an app update",
    "completed",
    37,
  ),
  project(
    { repository: "/demo/old/mobile", project: null },
    "preview-mobile-missing",
    "Check the legacy build",
    "completed",
    29,
  ),
  project(
    { repository: "/demo/old/site", project: null },
    "preview-legacy-archived",
    "Archive the first site",
    "completed",
    27,
  ),
  project(
    {
      repository: "/demo/removed/mobile",
      project: mobileApp.repository,
      checkout_branch: "ui/menu",
    },
    "preview-mobile-archived",
    "Retire the old menu",
    "completed",
    28,
  ),
  project(
    docsSite,
    "preview-docs-1",
    "Rewrite the quickstart",
    "completed",
    38,
  ),
  // Starts archived, so opening it with `dw_task` shows the archived notice.
  project(
    docsSite,
    "preview-docs-archived",
    "Retire the old changelog page",
    "completed",
    39,
  ),
  // A long history, so Done and All load it a page at a time.
  ...Array.from({ length: 60 }, (_, index) =>
    project(
      docsSite,
      `preview-docs-history-${index + 1}`,
      `Proofread docs page ${index + 1}`,
      "completed",
      index - 60,
    ),
  ),
  // A worktree default fell back, because the folder has no Git.
  {
    ...project(
      notesFolder,
      "preview-notes-plain",
      "Tidy the field notes",
      "completed",
      39,
    ),
    worker_profile: "implementer",
    workspace_strategy: "current_repo",
    workspace: notesFolder.repository,
    no_git: true,
    workspace_fallback: "no_git",
  },
  {
    ...project(
      sketchFolder,
      "preview-sketch",
      "Outline the sketch",
      "completed",
      40,
    ),
    worker_profile: "implementer",
    workspace_strategy: "current_repo",
    workspace: sketchFolder.repository,
    workspace_fallback: "no_commits",
  },
];

/** Missing folders stay missing after their approvals are removed. */
export function missingTaskFolder(task: Task) {
  return (
    task.project === null ||
    task.repository === "/demo/removed/mobile" ||
    previewProjects.some(
      (row) => row.repository === task.repository && row.missing,
    )
  );
}

const parentFolder: Project = {
  kind: "parent",
  repository: "/projects",
  name: "Projects",
};

/** Fixture registrations after edits in the host. */
export const projectsWith = ({
  parentApproval,
  addedProjects = [],
  removedProjects = [],
  projectNames = {},
}: PreviewOptions): Project[] =>
  [
    ...previewProjects,
    ...addedProjects
      .filter((path) => !previewProjects.some((p) => p.repository === path))
      .map((repository): Project => ({
        repository,
        name: repository.split("/").at(-1) ?? repository,
        kind: "repository",
        // Fixtures cannot run git, so the path says what it would find.
        ...(repository.startsWith("/demo/retired/")
          ? { missing: true }
          : { git: repository.includes("no-git") ? "none" : "ready" }),
      })),
    ...(parentApproval && !addedProjects.includes(parentFolder.repository)
      ? [parentFolder]
      : []),
  ]
    .map((row) =>
      row.inherited &&
      addedProjects.includes(row.repository) &&
      !removedProjects.includes(row.repository)
        ? { ...row, inherited: false }
        : row,
    )
    .filter(
      (row) =>
        !removedProjects.includes(
          row.inherited && row.project ? row.project : row.repository,
        ),
    )
    .map((project) => ({
      ...project,
      name: projectNames[project.repository] ?? project.name,
    }));
