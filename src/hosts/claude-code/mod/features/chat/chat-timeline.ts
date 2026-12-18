import { connectionTrouble } from "../../../../../panel/app/state/connection.ts";
import { selectedTask } from "../../../../../panel/app/state/selectors.ts";
import {
  composerMode,
  draftRow,
  groupImages,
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

/** The open task's Chat as read so far, with its child agents placed. */
export function chatTimeline(task: Task, state = view().state) {
  const { chat, draft } = state;
  const taskChat = chat?.task === task.id ? chat : undefined;
  if (!taskChat) return undefined;

  // Running child agents stay in place in the timeline, with a live status.
  const { timeline } = childTurns(taskChat.items, task.turn);

  // Pending steers and queued messages stay out of the timeline until sent.
  const waiting = new Set(
    [...task.pending_steers, ...task.queue].map((message) => message.id),
  );

  const items = groupImages(timeline).filter(
    (item) => !(item.kind === "message" && waiting.has(item.id)),
  );

  const writing = taskChat.newer
    ? undefined
    : draftRow(task, draft, taskChat.items);

  return { chat: taskChat, items, writing };
}

export type ChatTimeline = NonNullable<ReturnType<typeof chatTimeline>>;
