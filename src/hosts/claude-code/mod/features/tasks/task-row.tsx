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
  const [first, ...rest] = pendingQuestions(task);

  if (first?.question) {
    return rest.length
      ? `${rest.length + 1} questions · ${first.question}`
      : first.question;
  }

  if (task.pending_input) {
    return task.pending_input.kind === "permission"
      ? `Review ${task.pending_input.tool}`
      : "Review questions";
  }

  const { kind, label } = rowStatus(task);
  if (kind === "paused") return label;

  if (kind === "failed") {
    return label === "Failed"
      ? task.error?.split("\n")[0] || "Review failure"
      : label;
  }

  if (kind === "interrupted" && task.error) {
    return "Interrupted · Review and retry";
  }

  return openAsk(task) || (kind === "input" ? "Review request" : undefined);
}

/** A task in the list, which opens it, or picks it while selecting. */
export function TaskRow({ task, current, project, pick }: TaskRowProps) {
  const { controller, state } = view();
  const plan = pinnedPlan(task.plan);
  const progress = plan && planProgress(plan.steps);

  const detail = statusDetail(task);
  const subtitle = [project, checkoutLabel(task)].filter(Boolean).join(" · ");

  return (
    <RowButton
      id={`task-${task.id}`}
      label={[
        rowLabel(task, pick?.picked),
        detail === rowStatus(task).label ? undefined : detail?.slice(0, 256),
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={pick ? pick.toggle : () => controller.selection.select(task.id)}
    >
      {pick && <Icon name={pick.picked ? "checkbox-on" : "checkbox-off"} />}
      {state.panelSettings.row_icons && (
        <Icon name={taskWorkerIconName(task.worker_profile)} dim />
      )}
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <TaskTitle
          task={task}
          current={current}
          progress={
            progress && progress.done < progress.total
              ? `${progress.done}/${progress.total}`
              : undefined
          }
        />
        {[subtitle, detail].map((line) =>
          line ? (
            <Text dimColor size="footnote" wrap="truncate-end">
              {line.slice(0, 256)}
            </Text>
          ) : null,
        )}
      </Box>
    </RowButton>
  );
}
