import { busyStatuses } from "./model.ts";
import { rowStatus, type TaskStatusFields } from "./task-status.ts";

export type PreviewTarget = {
  conversation_id: string;
  hash?: string;
};

/** Only the fields needed to show a task and follow its turn. */
export function taskPreview(
  task: TaskStatusFields & {
    id: string;
    title: string;
    unread?: boolean;
  },
) {
  return {
    id: task.id,
    title: task.title,
    ...rowStatus(task),
    ...(task.unread && { unread: true }),
    ...(busyStatuses.includes(task.status) && { busy: true }),
  };
}

export type PreviewTask = ReturnType<typeof taskPreview>;
export type TaskPreviews = { hash: string; tasks: PreviewTask[] };
