import {
  composerMode,
  draftRow,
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

/** A wrap-up can only send an answer into an idle task. */
export function canAnswer(task: Task) {
  return (
    composerMode(task) === "idle" && !task.queue.length && !spentBudget(task)
  );
}

/** The open task's Chat as read so far, with its child agents placed. */
export function chatTimeline(task: Task) {
  const { chat, draft } = view().state;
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

  const items = timeline.filter(
    (item) => !(item.kind === "message" && waiting.has(item.id)),
  );

  const writing = taskChat.newer
    ? undefined
    : draftRow(task, draft, taskChat.items);

  return { chat: taskChat, items, writing, pinned };
}

export type ChatTimeline = NonNullable<ReturnType<typeof chatTimeline>>;
