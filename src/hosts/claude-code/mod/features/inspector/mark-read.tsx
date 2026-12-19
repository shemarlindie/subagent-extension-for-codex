import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";

/** Marks the task read, or unread to come back to it later. */
export function MarkRead({ task }: { task: Task }) {
  const { unread } = view().controller.taskActions;

  return (
    <NavRow
      id="task-read"
      icon={task.unread ? "preview" : "unread"}
      immediate
      label={task.unread ? "Mark read" : "Mark unread"}
      onPress={() => unread.toggle(task)}
    />
  );
}
