import type { Task } from "./model.ts";

/** Names the first task that is running or still stopping its worker. A Codex root stays active while its children run. */
export function taskDeletionBlocker(
  tasks: Task[],
  isActive: (task: Task) => boolean,
) {
  for (const task of tasks) {
    if (isActive(task)) {
      return `“${task.title}” is running. Stop it, then refresh the removal list and confirm.`;
    }

    if (task.worker) {
      return `“${task.title}” is waiting for its worker to stop. Wait a moment, then refresh the removal list and confirm.`;
    }
  }

  return undefined;
}
