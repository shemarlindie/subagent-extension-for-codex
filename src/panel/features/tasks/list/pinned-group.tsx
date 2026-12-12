import { useId, type ReactNode } from "react";

import { projectKey } from "../../../../core/shared/projects/project-key.ts";
import type { Task } from "../../../app/state/types.ts";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { usePinnedReorder, type RowReorder } from "./use-pinned-reorder.ts";

type PinnedGroupProps = {
  /** The pinned tasks shown, in the group's order. */
  tasks: Task[];
  /** Names each row's project, when the list spans several projects. */
  projectName?: (repository: string) => string;
  /** Whether rows can move, which selecting tasks turns off. */
  reorderable: boolean;
  renderRow: (task: Task, project?: string, reorder?: RowReorder) => ReactNode;
};

/**
 * The tasks the user pinned, above the rest of the list whatever its status
 * filter. Rows move by dragging or with Alt+Up/Down.
 */
export function PinnedGroup({
  tasks,
  projectName,
  reorderable,
  renderRow,
}: PinnedGroupProps) {
  const id = useId();
  const reorder = usePinnedReorder(tasks, reorderable);

  return (
    <div
      className="task-pinned"
      role="group"
      aria-labelledby={id}
      {...reorder.group}
    >
      <div className="task-group-header">
        <span className="task-pinned-heading" id={id}>
          <Icon name="pin" size={10} />
          Pinned
        </span>
      </div>
      {tasks.map((task, index) =>
        renderRow(
          task,
          projectName?.(projectKey(task)),
          reorder.row(task, index),
        ),
      )}
    </div>
  );
}
