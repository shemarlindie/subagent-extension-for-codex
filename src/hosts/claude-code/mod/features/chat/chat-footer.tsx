import { currentActivityStatus } from "../../../../../core/shared/tasks/activity/activity-status.ts";
import { pinnedPlan } from "../../../../../core/shared/tasks/plan.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { rowStatus } from "../../../../../panel/features/tasks/list/task-status.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { LiveChildren } from "./child-agents.tsx";
import { Composer } from "./composer.tsx";
import { FolderTrustNotice } from "./folder-trust-notice.tsx";
import { PlanCard } from "./plan.tsx";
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

type ChatFooterProps = { task: Task; timeline: ChatTimeline | undefined };

/** Everything that stays below Chat: progress, unsent messages and the composer. */
export function ChatFooter({ task, timeline }: ChatFooterProps) {
  const { reader } = view();
  const status = workingStatus(task);
  const plan = pinnedPlan(task.plan);

  return (
    <Box flexDirection="column">
      {!reader.atLatest && (
        <Action
          id="chat-latest"
          label={task.unread ? "↓ Unread messages" : "↓ Latest message"}
          quiet
          onPress={() => reader.showLatest()}
        />
      )}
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
        <Text color="suggestion" wrap="truncate-end">
          ● {status.label}
        </Text>
      )}
      <MessageQueue task={task} />
      <Composer task={task} />
    </Box>
  );
}
