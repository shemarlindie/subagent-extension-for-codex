import {
  pinnedPlan,
  planProgress,
} from "../../../../../core/shared/tasks/plan.ts";
import { rowStatus } from "../../../../../core/shared/tasks/task-status.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { Task } from "../../../../../panel/app/state/types.ts";
import { checkoutLabel } from "../../../../../panel/features/projects/selectors.ts";
import { openAsk } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { pendingQuestions } from "../../../../../panel/features/tasks/list/selectors.ts";
import { taskWorkerIconName } from "../../../../../panel/features/tasks/list/worker-profile-icons.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Icon } from "../../ui/icon.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";
import { TaskTitle } from "./task-dot.tsx";

type TaskRowProps = {
  task: Task;
  /** The open task, or the last one closed, which the list marks. */
  current: boolean;
  /** The task's project, where the list mixes projects. */
  project?: string;
  /** Turns the row into a checkbox, while selecting. */
  pick?: { picked: boolean; toggle: () => void };
};

/** Names a row for assistive tools, and for clients that show only labels. */
const rowLabel = (task: Task, picked?: boolean) =>
  [
    picked !== undefined && (picked ? "Selected" : "Not selected"),
    task.title,
    checkoutLabel(task),
    view().state.panelSettings.row_icons && titleCase(task.worker_profile),
    task.unread && "Unread",
    rowStatus(task).label,
  ]
    .filter(Boolean)
    .join(", ");

/** What the task is doing or waiting for, in a few words. */
function statusDetail(task: Task) {
  const questions = pendingQuestions(task).length;

  if (questions) {
    return questions === 1 ? "1 question" : `${questions} questions`;
  }

  if (task.pending_input) return `Needs input · ${task.pending_input.tool}`;

  if (task.status === "running" && task.live_activity) {
    return task.live_activity.text;
  }

  return openAsk(task) ?? rowStatus(task).label;
}

/** A task in the list, which opens it, or picks it while selecting. */
export function TaskRow({ task, current, project, pick }: TaskRowProps) {
  const { controller, state } = view();
  const plan = pinnedPlan(task.plan);
  const progress = plan && planProgress(plan.steps);

  const subtitle = [statusDetail(task), project, checkoutLabel(task)]
    .filter(Boolean)
    .join(" · ");

  return (
    <RowButton
      id={`task-${task.id}`}
      label={rowLabel(task, pick?.picked)}
      onPress={pick ? pick.toggle : () => controller.selection.select(task.id)}
    >
      {pick && (
        <Icon
          name={pick.picked ? "checkbox-on" : "checkbox-off"}
          dim={!pick.picked}
        />
      )}
      {state.panelSettings.row_icons && (
        <Icon name={taskWorkerIconName(task.worker_profile)} dim />
      )}
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <TaskTitle task={task} current={current} />
        <Text dimColor size="footnote" wrap="truncate-end">
          {subtitle}
        </Text>
      </Box>
      {progress && (
        <Text dimColor size="footnote" tabular>
          {`${progress.done}/${progress.total}`}
        </Text>
      )}
      {!pick && <Icon name="closed" size={13} dim />}
    </RowButton>
  );
}
