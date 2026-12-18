import { currentActivityStatus } from "../../../../core/shared/tasks/activity/activity-status.ts";
import type {
  ChatItem,
  ChatMessage,
  ChatViewedImage,
} from "../../../../core/shared/tasks/conversation/chat.ts";
import { busyStatuses } from "../../../../core/shared/tasks/model.ts";
import { rowStatus } from "../../../../core/shared/tasks/task-status.ts";
import type { Snapshot, Task } from "../../../app/state/types.ts";
import { selectedTask } from "../list/selectors.ts";
import { completeParagraphs } from "./drafts/complete-paragraphs.ts";
import type { DraftState } from "./drafts/draft-state.ts";

/** The last visible message, including paragraphs added to a streaming reply. */
export function chatEnd(state: Snapshot) {
  const task = selectedTask(state);
  const items = state.chat?.items;
  const last = (task && draftRow(task, state.draft, items)) ?? items?.at(-1);

  return {
    id: last?.id,
    text: last?.kind === "message" ? last.message.text : undefined,
  };
}

export type ChildStart = {
  kind: "child-start";
  id: string;
  name: string;
  event_id: number;
  timestamp: string;
};

/** Images the worker viewed one after another, shown in one row. */
export type ImageGroup = {
  kind: "images";
  /** The first image's id and event, so a growing group keeps its row. */
  id: string;
  event_id: number;
  images: [ChatViewedImage, ...ChatViewedImage[]];
};

export type TimelineItem = ChatItem | ChildStart | ImageGroup;

/** What a row of viewed images says. */
export const viewedImagesLabel = (count: number) =>
  count === 1 ? "Viewed an image" : `Viewed ${count} images`;

/** A row of Chat once viewed images are grouped. */
export type ChatRow = Exclude<TimelineItem, ChatViewedImage>;

/** Joins consecutive viewed images. Any other item between them ends a group. */
export function groupImages(items: TimelineItem[]) {
  const grouped: ChatRow[] = [];

  for (const item of items) {
    const previous = grouped.at(-1);

    if (item.kind !== "image") {
      grouped.push(item);
    } else if (previous?.kind === "images") {
      previous.images.push(item);
    } else {
      const { id, event_id } = item;
      grouped.push({ kind: "images", id, event_id, images: [item] });
    }
  }

  return grouped;
}

/**
 * What the composer can do for a task: start its next turn, steer or
 * queue into a running one, or only queue while the worker waits for input.
 */
export type ComposerMode = "idle" | "busy" | "input";

export function composerMode(task: Task): ComposerMode {
  if (task.pending_input) return "input";

  return busyStatuses.includes(task.status) ? "busy" : "idle";
}

/** What the worker is doing now, while the conversation is active. */
export function chatStatus(task: Task | undefined, events: Snapshot["events"]) {
  if (!task || composerMode(task) !== "busy") return;
  if (task.status !== "running") return rowStatus(task);

  const activity = events.length
    ? currentActivityStatus(events, task)
    : task.live_activity;

  if (!activity) return rowStatus(task);
  const { kind } = rowStatus({ ...task, live_activity: activity });

  return { kind, label: activity.text };
}

/** A budget the task has used up, with the amounts used and allowed. */
export type SpentBudget = {
  cost?: { used: number; allowed: number };
  runtime?: { usedMinutes: number; allowedMinutes: number };
};

/**
 * The limits an idle task has reached, so the next message can raise them;
 * undefined while it has room. Claude stops at its own cost estimate, so a
 * budget failure counts even a little under the limit.
 */
export function spentBudget(task: Task): SpentBudget | undefined {
  if (composerMode(task) !== "idle") return undefined;
  const { max_cost_usd, max_runtime_minutes } = task.budget;

  const cost = task.cost_usd ?? 0;
  const minutes = task.runtime_ms / 60000;
  const failed = task.status === "failed";

  const budgetRaise =
    task.budget_raised_for_turn?.turn === task.turn
      ? task.budget_raised_for_turn
      : undefined;

  const spent: SpentBudget = {
    ...(max_cost_usd !== null &&
    (cost >= max_cost_usd ||
      (failed &&
        !budgetRaise?.cost &&
        task.error_code === "cost_budget_exhausted"))
      ? { cost: { used: cost, allowed: max_cost_usd } }
      : {}),
    ...(max_runtime_minutes !== null &&
    (minutes >= max_runtime_minutes ||
      (failed &&
        !budgetRaise?.runtime &&
        task.error_code === "runtime_budget_exhausted"))
      ? {
          runtime: {
            usedMinutes: minutes,
            allowedMinutes: max_runtime_minutes,
          },
        }
      : {}),
  };

  return spent.cost || spent.runtime ? spent : undefined;
}

export const formatCost = (usd: number) =>
  `$${usd < 0.01 && usd > 0 ? usd.toFixed(3) : usd.toFixed(2)}`;

/** Keeps an adjacent outcome with the worker response from the same turn. */
export function responseOutcome(
  message?: TimelineItem,
  outcome?: TimelineItem,
) {
  return message?.kind === "message" &&
    message.message.from === "worker" &&
    outcome?.kind === "outcome" &&
    message.message.turn === outcome.turn
    ? outcome
    : undefined;
}

/**
 * The message being written as a Chat row, until Chat stores the message with
 * its id. The row shares that id, so the stored message replaces it in place.
 * It shows whole paragraphs only, and none until the first one finishes.
 */
export function draftRow(
  task: Task,
  draft: DraftState | undefined,
  stored: ChatItem[] = [],
): ChatMessage | undefined {
  const shown = draft?.task === task.id ? draft : task.draft;
  if (!shown || stored.some((item) => item.id === shown.message_id)) return;
  // The snapshot's draft holds its complete paragraphs already.
  const text = shown === draft ? shown.text : completeParagraphs(shown.text);
  if (!text) return;

  return {
    kind: "message",
    id: shown.message_id,
    event_id: Infinity,
    message: {
      id: shown.message_id,
      event_id: Infinity,
      timestamp: "",
      turn: task.turn,
      from: "worker",
      kind: "message",
      text,
    },
  };
}

/** The question the task's latest turn ended with, while it waits for an answer. */
export function openAsk(task: Task) {
  const { reply } = task;

  return reply?.turn === task.turn && composerMode(task) === "idle"
    ? reply.ask
    : undefined;
}
