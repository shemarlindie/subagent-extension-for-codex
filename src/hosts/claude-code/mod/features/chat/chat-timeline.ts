import { WAITING_MESSAGE_LIMIT } from "../../../../../core/shared/tasks/conversation/waiting-limit.ts";
import { connectionTrouble } from "../../../../../panel/app/state/connection.ts";
import { selectedTask } from "../../../../../panel/app/state/selectors.ts";
import {
  composerMode,
  draftRow,
  groupImages,
  spentBudget,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { childTurns } from "../../../../../panel/features/tasks/chat/timeline/child-turns.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { redrawAt, view } from "../../ui/view.ts";

/** Today's messages gain a date at local midnight. */
export function messageTime(timestamp: string) {
  const now = new Date();
  redrawAt(new Date(now).setHours(24, 0, 0, 0));

  return formatOutcomeTimestamp(timestamp, view().state.host, now);
}

/** A delayed button or Enter event cannot redirect a reply or decision. */
export function currentTarget(task: Task, stopping = false) {
  const state = view().controller.getSnapshot();
  const now = selectedTask(state);

  if (
    state.connected &&
    !connectionTrouble(state.connection) &&
    !state.busy &&
    !state.browsing &&
    !state.dialog &&
    now?.id === task.id &&
    now.turn === task.turn &&
    (stopping ||
      (now.pending_input?.id === task.pending_input?.id &&
        composerMode(now) === composerMode(task)))
  ) {
    return now;
  }

  view().host.notify("The task changed. Review it before trying again.");

  return undefined;
}

export function deliveryBlock(task: Task) {
  if (
    task.retry_pending ||
    task.queue.some((item) => item.submission === "uncertain")
  ) {
    return "Resolve delivery before sending.";
  }

  if (task.queue_paused && task.queue.length) {
    return "Resume or clear the paused queue first.";
  }

  if (task.pending_steers.length + task.queue.length >= WAITING_MESSAGE_LIMIT) {
    return "The queue is full.";
  }

  return undefined;
}

/** A wrap-up can only send an answer into an idle task. */
export function canAnswer(task: Task) {
  return (
    composerMode(task) === "idle" &&
    !task.queue.length &&
    !spentBudget(task) &&
    !deliveryBlock(task)
  );
}

/** The open task's Chat as read so far, with its child agents placed. */
export function chatTimeline(task: Task, state = view().state) {
  const { chat, draft } = state;
  const taskChat = chat?.task === task.id ? chat : undefined;
  if (!taskChat) return undefined;

  const active = task.status === "running" || task.status === "waiting";

  const { timeline, pinned } = childTurns(
    taskChat.items,
    task.turn,
    active ? task.turn : undefined,
  );

  // Pending steers and queued messages show above the composer until sent.
  const waiting = new Set(
    [...task.pending_steers, ...task.queue].map((message) => message.id),
  );

  const items = groupImages(timeline).filter(
    (item) => !(item.kind === "message" && waiting.has(item.id)),
  );

  const writing = taskChat.newer
    ? undefined
    : draftRow(task, draft, taskChat.items);

  return { chat: taskChat, items, writing, pinned };
}

export type ChatTimeline = NonNullable<ReturnType<typeof chatTimeline>>;
