import { childAgentName } from "../../events/child-agent.ts";
import { eventPayload } from "../../events/payload.ts";
import type { Event } from "../../events/types.ts";
import { lastEvent, toolTitle } from "../activity/activity-events.ts";
import { activityRows } from "../activity/activity-timeline.ts";

type ChildRow = {
  id: number;
  timestamp: string;
  kind: "tool" | "message" | "result";
  text: string;
  failed?: boolean;
};

/** One disclosure anchored at its first delivery, updated through event_id. */
export type ChatChild = {
  kind: "child";
  id: string;
  event_id: number;
  turn: number;
  name: string;
  /** Placement of the launch line and the launch time reported by Codex. */
  start?: { event_id: number; timestamp: string };
  /** First delivery of the current terminal marker, for placement in Chat history. */
  ended_event_id?: number;
  lifecycle?: "started" | "completed" | "interrupted";
  /** The current terminal marker reports an error. */
  failed?: boolean;
  rows: ChildRow[];
};

type ChildHistory = {
  thread: string;
  turn: number;
  events: [Event, ...Event[]];
};

function childTool(event: Event) {
  return (
    eventPayload(event, "tool.started") ?? eventPayload(event, "tool.completed")
  );
}

/** A recovered launch goes before an already visible finish and keeps its native time. */
function childStart(events: Event[]): ChatChild["start"] {
  let firstMarker: number | undefined;

  for (const event of events) {
    const marker = childTool(event)?.child_lifecycle;
    if (!marker) continue;
    firstMarker ??= event.id;

    if (marker.kind === "started") {
      return {
        event_id: firstMarker,
        timestamp:
          eventPayload(event, "tool.completed")?.started_at ??
          event.occurred_at ??
          event.timestamp,
      };
    }
  }

  return undefined;
}

type ActivityRow = ReturnType<typeof activityRows>[number];

/** The history row for a child's tool, message or reported result. */
function childRow({ group, id, timestamp }: ActivityRow): ChildRow | undefined {
  const first = group.events[0];
  const tool = childTool(first);
  const message = eventPayload(first, "agent.message");

  if (tool?.child_lifecycle) {
    // Claude reports a child's result only in its finish marker.
    const finish = eventPayload(lastEvent(group.events), "tool.completed");
    const text = finish?.content;

    return tool.child_lifecycle.kind !== "started" && typeof text === "string"
      ? { id, timestamp, kind: "result", text }
      : undefined;
  }

  if (tool) {
    const { title, summary } = toolTitle(group.events);

    return {
      id,
      timestamp,
      kind: "tool",
      text: [title, summary].filter(Boolean).join(" · "),
      ...(group.state === "failed" && { failed: true }),
    };
  }

  return (
    message && {
      id,
      timestamp,
      kind: message.phase === "final_answer" ? "result" : "message",
      text: message.text,
    }
  );
}

function childItem(
  { thread, turn, events }: ChildHistory,
  codex: boolean,
): ChatChild {
  let name: string | undefined;
  let assignment: string | undefined;
  let outcome: Pick<ChatChild, "lifecycle" | "failed" | "ended_event_id"> = {};
  let nativeTurn: string | undefined;
  const rows: ChildRow[] = [];

  // Pair tool events and order them as Activity does.
  for (const row of activityRows(events, codex)) {
    const { group, id } = row;
    const first = group.events[0];
    const tool = childTool(first);
    const marker = tool?.child_lifecycle;

    const origin =
      tool?.agent_origin ?? eventPayload(first, "agent.message")?.agent_origin;

    // A follow-up reuses the thread. Its first action supersedes the previous
    // turn's outcome even when the parent emits no second spawn marker.
    if (!marker && origin) {
      if (nativeTurn && nativeTurn !== origin.turn_id) outcome = {};

      nativeTurn = origin.turn_id;
      name ??= origin.name;
    }

    if (marker) {
      const finish = eventPayload(lastEvent(group.events), "tool.completed");
      name = marker.name ?? name;

      // A failed finish's summary is its error, so only a start names the assignment.
      if (marker.kind === "started") {
        outcome = { lifecycle: "started" };
        assignment = group.summary ?? assignment;
      } else {
        outcome = {
          lifecycle: marker.kind,
          ended_event_id: id,
          ...(finish?.error && { failed: true }),
        };
      }
    }

    const item = childRow(row);
    if (item) rows.push(item);
  }

  return {
    kind: "child",
    id: `child_${turn}_${thread}`,
    turn,
    event_id: lastEvent(events).id,
    name: childAgentName(thread, assignment || name),
    ...outcome,
    start: childStart(events),
    rows,
  };
}

/**
 * Group by service turn and native thread before ordering events inside each
 * child. Codex rows follow native time and Claude rows delivery order.
 */
export function childChatItems(events: Event[], codex: boolean) {
  const items = new Map<number, ChatChild>();
  const children = new Map<string, ChildHistory>();
  let turn = 1;

  for (const event of events) {
    const started = eventPayload(event, "task.started");

    if (started) {
      turn = started.turn;
      continue;
    }

    const tool = childTool(event);

    const payload = tool ?? eventPayload(event, "agent.message");

    const thread =
      tool?.child_lifecycle?.thread_id ?? payload?.agent_origin?.thread_id;

    if (!thread) continue;
    const serviceTurn = payload?.service_turn ?? turn;
    const key = `child_${serviceTurn}_${thread}`;
    const child = children.get(key);
    if (child) child.events.push(event);
    else children.set(key, { thread, turn: serviceTurn, events: [event] });
  }

  for (const child of children.values()) {
    items.set(child.events[0].id, childItem(child, codex));
  }

  return items;
}
