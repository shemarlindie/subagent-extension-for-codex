import { shellQuote } from "../../../core/shared/text.ts";
import type { Task } from "../tasks/types.ts";
import type { ChangeScope, FileDiff, ListedChange } from "./types.ts";

export const SCOPES: { value: ChangeScope; label: string }[] = [
  { value: "task", label: "Whole task" },
  { value: "turn", label: "This turn" },
];

export const CHANGES_NOTE =
  "Edits recorded from this task's tools, including committed edits. File previews show the file as it is now.";

/** The short tag keeps narrow file headers readable; the note explains it. */
export const COMMAND_NOTE = "Changed by a command.";

/** Why a file's diff has no lines to show. */
export function emptyDiffNote(file: ListedChange, diff?: FileDiff) {
  if (file.incomplete) return "An edit to this file wasn't recorded.";

  return diff?.status === "ready" && !diff.diff
    ? "Diff unavailable"
    : "No content changes";
}

/** Commands for a worktree task's branch, while it has one. */
export function worktreeCommands(task: Task) {
  const { branch, workspace, base_commit: base } = task;

  if (
    task.workspace_strategy !== "worktree" ||
    !branch ||
    task.branch_deleted
  ) {
    return [];
  }

  return [
    { label: "Branch", command: branch },
    ...(task.workspace_removed
      ? [{ label: "Check out", command: `git checkout ${branch}` }]
      : []),
    ...(workspace && !task.workspace_removed
      ? [{ label: "Worktree", command: `cd ${shellQuote(workspace)}` }]
      : []),
    ...(base
      ? [{ label: "Compare", command: `git diff ${base}...${branch}` }]
      : []),
    { label: "Push", command: `git push -u origin ${branch}` },
  ];
}
