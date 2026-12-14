import type { PreviewTask } from "../../../../../core/shared/tasks/task-previews.ts";
import { rowStatus } from "../../../../../core/shared/tasks/task-status.ts";
import type { Task } from "../../../../../panel/app/state/types.ts";
import { statusTone } from "../../../../../panel/features/tasks/list/task-status.ts";
import { Dot } from "../../ui/dot.tsx";
import { Box, Text } from "../../ui/elements.ts";

type TaskDotProps = {
  task: Task | PreviewTask;
  /** Draws a muted dot for a task that has nothing to show. */
  always?: boolean;
};

/** A dot for a task that needs input, is working or has something unread. */
export function TaskDot({ task, always = false }: TaskDotProps) {
  const status = statusTone("kind" in task ? task.kind : rowStatus(task).kind);
  const tone = status === "quiet" && task.unread ? "unread" : status;
  if (tone === "quiet" && !always) return null;

  return <Dot tone={tone} />;
}

type TitleProps = { task: Task; heading?: boolean; current?: boolean };

/** The dot stays beside the title when it fits and stays visible when it truncates. */
export function TaskTitle({ task, heading, current }: TitleProps) {
  return (
    <Box columnGap={1} alignItems="center">
      <Box flexShrink={1}>
        <Text
          size={heading ? "heading" : "body"}
          weight={heading || current || task.unread ? "semibold" : "medium"}
          wrap="truncate-end"
        >
          {task.title}
        </Text>
      </Box>
      <TaskDot task={task} />
    </Box>
  );
}
