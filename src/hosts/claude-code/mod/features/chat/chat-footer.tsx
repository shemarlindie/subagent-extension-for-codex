import { currentActivityStatus } from "../../../../../core/shared/tasks/activity/activity-status.ts";
import { pinnedPlan } from "../../../../../core/shared/tasks/plan.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { rowStatus } from "../../../../../panel/features/tasks/list/task-status.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Marked } from "../../ui/marked.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { isTallTerminal, isTerminal, view } from "../../ui/view.ts";
import { TaskDot } from "../tasks/task-dot.tsx";
import { LiveChildren } from "./child-agents.tsx";
import { Composer, composerRows } from "./composer.tsx";
import { FolderTrustNotice } from "./folder-trust-notice.tsx";
import { PlanCard, planCardRows } from "./plan.tsx";
import { MessageQueue } from "./queue.tsx";
import { pinnedChildren, type ChatTimeline } from "./timeline.tsx";

/** What the worker is doing now, while it works. */
function workingStatus(task: Task) {
  const { events } = view().state;
  if (composerMode(task) !== "busy") return undefined;

  const activity =
    task.status === "running" && events.length
      ? currentActivityStatus(events, task)
      : task.live_activity;

  const status = rowStatus({ ...task, live_activity: activity });

  return {
    label: task.status === "running" && activity ? activity.text : status.label,
    working:
      status.kind === "running" && activity?.text !== "Compacting context",
  };
}

const STATUS_ROWS = 1.8;

/** The footer's usual height, which leaves out what rarely shows. */
export function chatFooterRows(task: Task) {
  const plan = pinnedPlan(task.plan);

  return (
    composerRows(task) +
    (plan ? planCardRows(task.id, plan) : 0) +
    (workingStatus(task) ? STATUS_ROWS : 0)
  );
}

type ChatFooterProps = { task: Task; timeline: ChatTimeline | undefined };

/** Everything that stays below Chat: progress, unsent messages and the composer. */
export function ChatFooter({ task, timeline }: ChatFooterProps) {
  const status = workingStatus(task);
  const plan = pinnedPlan(task.plan);

  return (
    <Box flexDirection="column" gap="xs">
      <FolderTrustNotice task={task} />
      <LiveChildren agents={pinnedChildren(timeline)} />
      {plan && (
        <PlanCard
          taskId={task.id}
          plan={plan}
          working={Boolean(status?.working)}
        />
      )}
      {status && (
        <Box
          paddingX={rowInset()}
          marginTop={plan && isTallTerminal() ? "md" : 0}
          marginBottom={isTerminal() ? "md" : 0}
        >
          <Marked dot mark={<TaskDot task={task} always />}>
            <Text dimColor size="footnote" wrap="truncate-end">
              {status.label}
            </Text>
          </Marked>
        </Box>
      )}
      <MessageQueue task={task} />
      <Composer task={task} />
    </Box>
  );
}
