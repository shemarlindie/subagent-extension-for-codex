import { memo } from "react";

import { useSnapshot } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Checkbox } from "../../../shared/components/checkbox/checkbox.tsx";
import { formatUserDateTime } from "../../../shared/utils/user-date-time.ts";

type ArchivedTaskRowProps = {
  task: Task;
  checked: boolean;
  disabled: boolean;
  onCheck: (id: string, checked: boolean) => void;
};

/** An archived task in a project's archive, with a box to select it. */
export const ArchivedTaskRow = memo(function ArchivedTaskRow({
  task,
  checked,
  disabled,
  onCheck,
}: ArchivedTaskRowProps) {
  const host = useSnapshot((state) => state.host);

  const archived = task.archived_at
    ? formatUserDateTime(task.archived_at, host, {
        second: undefined,
        timeZoneName: undefined,
      })
    : undefined;

  return (
    <li className="archived-task" data-task={task.id}>
      <label className="archived-task-label">
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(value) => onCheck(task.id, value)}
        />
        <span className="archived-task-text">
          <span className="archived-task-title">{task.title}</span>
          {archived && (
            <span className="archived-task-meta">
              Archived <time dateTime={task.archived_at}>{archived}</time>
            </span>
          )}
        </span>
      </label>
    </li>
  );
});
