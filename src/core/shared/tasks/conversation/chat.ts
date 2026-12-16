import type { EventPayloadMap } from "../../events/event-contract.ts";
import { eventPayload } from "../../events/payload.ts";
import type { Event } from "../../events/types.ts";
import { compactionTitle } from "../compaction.ts";
import { failureMessage } from "../failure.ts";
import type { Sender, Task } from "../model.ts";
import type { FileVisualPayload, ViewedImage } from "../visual-contract.ts";
import { visualId } from "../visual.ts";
import { childChatItems, type ChatChild } from "./child-chat.ts";
import {
  conversation,
  MESSAGE_EVENTS,
  type ConversationMessage,
} from "./messages.ts";

/**
 * Events Chat is built from, besides compaction markers. Input requests add
 * no item, since Chat shows the pending request from the task, but reading
 * them moves Chat's cursor past every `READ_EVENTS` event it has shown.
 */
export const CHAT_EVENTS = [
  "agent.compacted",
  ...MESSAGE_EVENTS,
  "task.turn_ended",
  "task.failed",
  "task.folder_trusted",
  "task.session_started",
  "task.worktree_recreated",
  "agent.limited",
  "agent.input_required",
  "task.plan_ended",
];

/**
 * Whether Chat reads this event, including child tools, answers to a question
 * and compaction markers that Claude reports among its other activity.
 * Stored events keep the answer in their `chat` column, so changing it needs
 * a migration that updates them.
 */
export const isChatEvent = (type: string, data: Record<string, unknown>) =>
  CHAT_EVENTS.includes(type) ||
  ((type === "tool.started" || type === "tool.completed") &&
    (data.agent_origin !== undefined || data.child_lifecycle !== undefined)) ||
  (type === "tool.completed" &&
    (data.generated_image === true || data.viewed_image !== undefined)) ||
  (type === "agent.input_decision" && data.answers !== undefined) ||
  (type === "claude.activity" &&
    (data.subtype === "compact_boundary" || data.compact_result === "failed"));

type ChatEvent = { id: string; event_id: number; timestamp: string };

/** How a turn ended, for its outcome row. */
export type TurnOutcome = ChatEvent &
  Pick<
    EventPayloadMap["task.turn_ended"],
    "turn" | "outcome" | "runtime_ms" | "cost_usd"
  > & {
    kind: "outcome";
    error?: string;
  };

/** A small marker between messages. */
export type ChatNote = ChatEvent & {
  kind: "note";
  note:
    | "folder_trust"
    | "session"
    | "worktree"
    | "compaction"
    | "failure"
    | "limited"
    | "unsupported";
  text: string;
  /** The setting change explained by a session limit note. */
  limit?: Omit<EventPayloadMap["agent.limited"], "reason">;
};

/** A message in Chat, with the id and event it keeps from the conversation. */
export type ChatMessage = {
  kind: "message";
  id: string;
  event_id: number;
  message: ConversationMessage;
};

/** Answers to the worker's questions, from whoever answered them. */
export type ChatAnswers = ChatEvent & {
  kind: "answers";
  from: Sender;
  /** Each question with its answer, in question order. */
  answers: { question: string; answer: string }[];
};

/** A plan that left the pinned card, with its final steps. */
export type ChatPlan = ChatEvent &
  Pick<EventPayloadMap["task.plan_ended"], "steps"> & { kind: "plan" };

/** A visual the worker showed, at its latest version, which the panel reads by its file. */
export type ChatVisual = ChatEvent &
  Pick<FileVisualPayload, "visual" | "title" | "file" | "mime_type"> & {
    kind: "visual";
  };

/** An image the worker viewed, which the panel reads by its file. */
export type ChatViewedImage = ChatEvent &
  Omit<ViewedImage, "bytes"> & { kind: "image" };

export type ChatItem =
  | ChatMessage
  | TurnOutcome
  | ChatNote
  | ChatAnswers
  | ChatPlan
  | ChatVisual
  | ChatViewedImage
  | ChatChild;

const eventFields = (e: Event) => ({
  id: `evt_${e.id}`,
  event_id: e.id,
  timestamp: e.timestamp,
});

/** The note for a failure that no turn outcome shows. */
function failureNote(
  e: Event,
  failed: Pick<Task, "error_code" | "error">,
): ChatNote {
  return {
    kind: "note",
    ...eventFields(e),
    note: "failure",
    text: `Task failed: ${failureMessage(failed) ?? "Unknown error"}`,
  };
}

/** A viewed image, or the note for a generated one that Chat no longer shows. */
function imageMarker(
  e: Event,
  { viewed_image, generated_image }: EventPayloadMap["tool.completed"],
): ChatViewedImage | ChatNote | undefined {
  if (viewed_image) {
    const { name, file, mime_type } = viewed_image;

    return { kind: "image", ...eventFields(e), name, file, mime_type };
  }

  return generated_image
    ? {
        kind: "note",
        ...eventFields(e),
        note: "unsupported",
        text: "Generated image not shown: images from older versions are no longer supported",
      }
    : undefined;
}

function marker(
  e: Event,
): Exclude<ChatItem, ChatMessage | TurnOutcome | ChatChild> | undefined {
  const fields = eventFields(e);

  const note = (note: ChatNote["note"], text: string): ChatNote => ({
    kind: "note",
    ...fields,
    note,
    text,
  });

  if (e.type === "task.folder_trusted") {
    return note(
      "folder_trust",
      "Folder trusted · Project settings apply next turn",
    );
  }

  const { view } = e;

  if (view.kind === "known") {
    if (view.type === "task.session_started") {
      return note(
        "session",
        view.data.reason === "no_session"
          ? "New session: the task had none to continue"
          : "New session: the earlier one couldn't continue",
      );
    }

    if (view.type === "task.worktree_recreated") {
      return note(
        "worktree",
        view.data.from === "base"
          ? "Worktree recreated from the base commit, since its branch was deleted"
          : "Worktree recreated from its branch",
      );
    }

    if (view.type === "agent.limited") {
      const { reason, ...limit } = view.data;

      return { ...note("limited", reason), limit };
    }
  }

  const compacted = compactionTitle(e);
  if (compacted) return note("compaction", compacted);

  if (
    e.type === "claude.activity" &&
    e.presentation?.statusTitle === "Context compaction failed"
  ) {
    return note("failure", "Context compaction failed");
  }

  if (view.kind === "known") {
    if (view.type === "task.plan_ended") {
      return { kind: "plan", ...fields, steps: view.data.steps };
    }

    if (view.type === "agent.visual") {
      const { data } = view;
      const id = visualId(data.visual);

      if ("code" in data) {
        return {
          ...note(
            "unsupported",
            `Visual "${data.title}" not shown: inline visuals are no longer supported`,
          ),
          id,
        };
      }

      const { visual, title, file, mime_type } = data;

      return { kind: "visual", ...fields, id, visual, title, file, mime_type };
    }

    if (view.type === "tool.completed") return imageMarker(e, view.data);

    if (view.type === "agent.input_decision" && view.data.answers) {
      return {
        kind: "answers",
        ...fields,
        from: view.data.authority,
        answers: Object.entries(view.data.answers).map(
          ([question, answer]) => ({
            question,
            answer,
          }),
        ),
      };
    }
  }

  return undefined;
}

/**
 * Puts a visual's new version, or the note for an older inline one, where the
 * visual is, if it's among `items`. A read that starts after the first
 * version gets it as a new item, which the panel puts in place.
 */
function replacedVisual(items: ChatItem[], marker: ChatItem) {
  const visual =
    marker.kind === "visual" ||
    (marker.kind === "note" && marker.note === "unsupported");

  if (!visual) return false;
  const index = items.findIndex((item) => item.id === marker.id);
  if (index < 0) return false;
  items[index] = marker;

  return true;
}

function chatMessage(message: ConversationMessage): ChatMessage {
  return {
    kind: "message",
    id: message.id,
    event_id: message.event_id,
    message,
  };
}

/** A visual or compact command has its own row in Chat. */
function showMessage(
  message: ConversationMessage,
  event: Event,
  compacted: Set<number>,
) {
  return (
    message.kind !== "visual" &&
    !(
      compacted.has(message.turn) &&
      eventPayload(event, "agent.reply")?.command_output
    )
  );
}

/**
 * Chat for a task, in order: its conversation (see `conversation`), answers
 * to the worker's questions, plans that left the pinned card, visuals at
 * their latest version where they were first shown, images the worker viewed,
 * an outcome row where each turn ended, with a failed turn's error, standalone
 * task failures, and small notes for a new session, worktree recreation,
 * compaction, a session limited to less than the task asked for, and older
 * inline visuals and generated images that Chat no longer shows. A
 * compaction's note stands in for the output of the command that ran it.
 */
export function chatItems(task: Task, events: Event[]): ChatItem[] {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const [request, ...messages] = conversation(task, sorted);
  const children = childChatItems(sorted, task.provider === "codex");
  const compactedTurns = new Set<number>();
  const items: ChatItem[] = [chatMessage(request)];
  let turn = 1;
  let next = 0;
  let failedOutcome: TurnOutcome | undefined;

  for (const e of sorted) {
    const message = messages[next];

    if (message?.event_id === e.id) {
      next++;

      if (showMessage(message, e, compactedTurns)) {
        items.push(chatMessage(message));
      }
    }

    const turnEnded = eventPayload(e, "task.turn_ended");
    const failed = eventPayload(e, "task.failed");
    turn = eventPayload(e, "task.started")?.turn ?? turn;

    if (turnEnded) {
      const outcome: TurnOutcome = {
        kind: "outcome",
        id: `turn_${turnEnded.turn}_${e.id}`,
        event_id: e.id,
        timestamp: e.timestamp,
        ...turnEnded,
      };

      items.push(outcome);
      failedOutcome = outcome.outcome === "failed" ? outcome : undefined;
    } else if (failed) {
      if (failedOutcome) {
        failedOutcome.error = failureMessage(failed);

        // A read after the outcome row gets it again, with its error.
        failedOutcome.event_id = e.id;
      } else {
        items.push(failureNote(e, failed));
      }

      failedOutcome = undefined;
    } else {
      if (
        eventPayload(e, "task.instruction") !== undefined ||
        eventPayload(e, "task.queued") !== undefined ||
        eventPayload(e, "task.started") !== undefined
      ) {
        failedOutcome = undefined;
      }

      const row = children.get(e.id) ?? marker(e);

      if (row && !replacedVisual(items, row)) {
        items.push(row);

        if (row.kind === "note" && row.note === "compaction") {
          compactedTurns.add(turn);
        }
      }
    }
  }

  return items;
}
