import type { ActivityState } from "../../../../core/shared/tasks/activity/activity-events.ts";
import { statusLabel } from "../../../app/state/selectors.ts";
import type { Task } from "../../../app/state/types.ts";
import { MotionContent } from "../../../shared/components/motion/motion-content.tsx";
import { TaskStatusIcon } from "../list/task-status-icon.tsx";
import { rowStatus } from "../list/task-status.ts";

interface TaskStatusProps {
  task: Task;
  activity?: { text: string; state: ActivityState };
}

export function TaskStatus({ task, activity }: TaskStatusProps) {
  const presentation = rowStatus(
    activity ? { ...task, live_activity: activity } : task,
  );

  return (
    <>
      <TaskStatusIcon
        kind={presentation.kind}
        label={presentation.label}
        decorative
      />
      <MotionContent changeKey={statusLabel(task)}>
        {statusLabel(task)}
      </MotionContent>
    </>
  );
}
