import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";

export const reviewLists = {
  tasks: {
    title: "Tasks to remove",
    unit: "task",
    searchLabel: "Search tasks, paths or branches",
  },
  changes: {
    title: "Worktrees with changes",
    unit: "worktree",
    searchLabel: "Search worktrees with changes",
  },
  folders: {
    title: "Missing folders",
    unit: "folder",
    searchLabel: "Search folder paths",
  },
};

export type ReviewKind = keyof typeof reviewLists;

export function matchesReview(
  item: TaskDeletionTarget | string,
  search: string,
) {
  if (typeof item === "string") return item.toLowerCase().includes(search);

  const { title, id, repository, worktree, branch, retainedWorktree } = item;

  return [
    title,
    id,
    repository,
    worktree,
    branch,
    retainedWorktree?.worktree,
    retainedWorktree?.branch,
  ].some((value) => value?.toLowerCase().includes(search));
}
