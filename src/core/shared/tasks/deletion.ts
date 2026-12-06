import type { Task } from "./model.ts";

/** Names the first running task. A Codex root stays active while its children run. */
export function taskDeletionBlocker(
  tasks: Task[],
  isActive: (task: Task) => boolean,
) {
  const task = tasks.find(isActive);

  return (
    task &&
    `“${task.title}” is running. Stop it, then refresh the removal list and confirm.`
  );
}
