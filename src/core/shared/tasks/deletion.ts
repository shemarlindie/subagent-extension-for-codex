import type { Task } from "./model.ts";

/** Names the first running or held task. A Codex root stays active while its children run. */
export function taskDeletionBlocker(
  tasks: Task[],
  isActive: (task: Task) => boolean,
) {
  for (const task of tasks) {
    if (isActive(task)) {
      return `“${task.title}” is running. Stop it, then refresh the removal list and confirm.`;
    }

    if (task.execution) {
      return `“${task.title}” is awaiting recovery. Resolve its held turn in Chat, then refresh the removal list and confirm.`;
    }
  }

  return undefined;
}
