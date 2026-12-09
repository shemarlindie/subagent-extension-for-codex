import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  docsSite,
  mobileApp,
  notesFolder,
  sketchFolder,
  taskBase,
  timestamps,
} from "./scenario-context.ts";

// Projects of uneven sizes, so All projects shows long groups stopping at
// "Show more" beside short ones. Their own thread keeps dev-thread unchanged.
const PROJECTS_THREAD = "projects-thread";

const project = (
  repository: string,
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
    conversation_id: PROJECTS_THREAD,
    status,
    runtime_ms: status === "queued" ? 0 : 60000,
    ...timestamps(start, 1),
  }) satisfies Task;

export const projectTasks: Task[] = [
  project(
    mobileApp.repository,
    "preview-mobile-1",
    "Add offline sync",
    "completed",
    30,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-2",
    "Fix the login crash on Android",
    "failed",
    31,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-3",
    "Trim the app bundle",
    "completed",
    32,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-4",
    "Update push notification copy",
    "completed",
    33,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-5",
    "Migrate to the new navigation API",
    "completed",
    34,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-6",
    "Profile cold start time",
    "completed",
    35,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-7",
    "Review the tablet layouts",
    "queued",
    36,
  ),
  project(
    mobileApp.repository,
    "preview-mobile-8",
    "Audit app permissions",
    "completed",
    37,
  ),
  project(
    docsSite.repository,
    "preview-docs-1",
    "Rewrite the quickstart",
    "completed",
    38,
  ),
  // Starts archived, so opening it with `dw_task` shows the archived notice.
  project(
    docsSite.repository,
    "preview-docs-archived",
    "Retire the old changelog page",
    "completed",
    39,
  ),
  // A long history, so Done and All load it a page at a time.
  ...Array.from({ length: 60 }, (_, index) =>
    project(
      docsSite.repository,
      `preview-docs-history-${index + 1}`,
      `Proofread docs page ${index + 1}`,
      "completed",
      index - 60,
    ),
  ),
  // A worktree default fell back, because the folder has no Git.
  {
    ...project(
      notesFolder.repository,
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
      sketchFolder.repository,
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
