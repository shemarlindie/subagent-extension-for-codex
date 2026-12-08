import type { MessageAttachment } from "../../attachments/model.ts";
import type { Event } from "../../events/types.ts";
import type { Delivery, Sender, TaskView } from "../model.ts";
import type { AgentVisualPayload } from "../visual-contract.ts";
import { visualId, visualPlaceholder } from "../visual.ts";
import type { WrapUp } from "../wrap-up-contract.ts";

/** Events a conversation is derived from, besides the task's own request. */
export const MESSAGE_EVENTS = [
  "task.started",
  "task.instruction",
  "agent.message",
  "agent.reply",
  "agent.visual",
];

/** The id of a task's request in its conversation and attachments. */
export const REQUEST_ID = "request";

/** One message in a task's conversation. */
export type ConversationMessage = {
  /**
   * Stable across its life: a sent message's `message_id`, a worker
   * message's SDK message id, `request` for the task's own request.
   */
  id: string;
  /** The event it was last updated by; 0 for the request. */
  event_id: number;
  timestamp: string;
  /** The turn it belongs to. */
  turn: number;
  from: Sender | "worker";
  /**
   * `reply` is the text that ended a successful turn. `visual` stands in for
   * a visual the panel shows, which Chat reads as its own item.
   */
  kind: "request" | "message" | "reply" | "visual";
  text: string;
  delivery?: Delivery;
  /** A steer the running turn hasn't taken, or one waiting in the queue. */
  state?: "pending_steer" | "queued";
  /** The request's or a sent message's attachments, which Chat reads with it. */
  attachments?: MessageAttachment[];
  /** A reply's wrap-up from the worker. */
  wrap_up?: WrapUp;
  /** A visual's published file, when the caller gives `conversation` its folder. */
  path?: string;
};

/** Index queued messages by their delivery state for the conversation. */
function queueStates(task: TaskView) {
  const waiting = new Map<string, Pick<ConversationMessage, "state">>();
  for (const { id } of task.queue) waiting.set(id, { state: "queued" });

  for (const { id } of task.pending_steers) {
    waiting.set(id, { state: "pending_steer" });
  }

  return waiting;
}

/** A visual's line, with its published file's path when the caller gives one. */
function visualLine(
  data: AgentVisualPayload,
  visualPath?: (file: string) => string,
) {
  return {
    text: visualPlaceholder(data.visual, data.title),
    ...("file" in data && visualPath && { path: visualPath(data.file) }),
  };
}

/**
 * A task's conversation from its events, in order: its request, the
 * messages the user and parent sent, the worker's messages and each
 * successful turn's reply, with a line for each visual the worker showed. A
 * reply that repeats the turn's last worker message takes that message's
 * place and id, so it doesn't show twice. A visual's new version updates its
 * line. `visualPath` gives a published file's path.
 */
export function conversation(
  task: TaskView,
  events: Event[],
  visualPath?: (file: string) => string,
): [ConversationMessage, ...ConversationMessage[]] {
  const waiting = queueStates(task);
  let turn = 1;

  // The task's request always opens its conversation.
  const messages: [ConversationMessage, ...ConversationMessage[]] = [
    {
      id: REQUEST_ID,
      event_id: 0,
      timestamp: task.created_at,
      turn,
      from: task.created_by,
      kind: "request",
      text: task.description,
    },
  ];

  for (const { id: event_id, timestamp, view } of events.toSorted(
    (a, b) => a.id - b.id,
  )) {
    if (view.kind !== "known") continue;
    const position = { event_id, timestamp, turn };

    if (view.type === "task.started") {
      turn = view.data.turn;
    } else if (view.type === "task.instruction") {
      const { message_id: id, from, message: text, delivery } = view.data;

      messages.push({
        ...position,
        kind: "message",
        id,
        from,
        text,
        delivery,
        ...waiting.get(id),
      });
    } else if (view.type === "agent.message") {
      const { message_id, parent_tool_use_id, agent_origin, text } = view.data;
      if (parent_tool_use_id || agent_origin || !text.trim()) continue;
      const id = message_id ?? `evt_${event_id}`;
      const previous = messages.at(-1);

      // Text blocks of one SDK message form one message.
      if (previous?.id === id && previous.from === "worker") {
        previous.text += "\n\n" + text;
        previous.event_id = event_id;
      } else {
        messages.push({
          ...position,
          id,
          from: "worker",
          kind: "message",
          text,
        });
      }
    } else if (view.type === "agent.visual") {
      const id = visualId(view.data.visual);
      const update = { ...position, ...visualLine(view.data, visualPath) };
      const shown = messages.find((m) => m.id === id);
      if (shown) Object.assign(shown, update);
      else messages.push({ id, from: "worker", kind: "visual", ...update });
    } else if (view.type === "agent.reply") {
      const { turn, text, wrap_up } = view.data;
      const wrapUp = wrap_up ? { wrap_up } : {};

      const last = messages.findLast(
        (m) => m.from === "worker" && m.kind !== "visual" && m.turn === turn,
      );

      if (last?.kind === "message" && last.text.trim().endsWith(text.trim())) {
        Object.assign(last, { kind: "reply", event_id, ...wrapUp });
      } else {
        messages.push({
          event_id,
          timestamp,
          turn,
          id: `reply_${event_id}`,
          from: "worker",
          kind: "reply",
          text,
          ...wrapUp,
        });
      }
    }
  }

  // A reply folded into its SDK message moves it to the reply's event, which
  // can follow a message sent during the turn. Keep cursor order.
  return messages.sort((a, b) => a.event_id - b.event_id);
}
