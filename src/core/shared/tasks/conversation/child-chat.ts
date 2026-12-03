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

function childItem({ thread, turn, events }: ChildHistory): ChatChild {
  let name: string | undefined;
  let assignment: string | undefined;
  let lifecycle: ChatChild["lifecycle"];
  let ended: number | undefined;
  let nativeTurn: string | undefined;
  const rows: ChildRow[] = [];

  // Pair tool events and place recovered actions by their native start time.
  for (const { group, id, timestamp } of activityRows(events, true)) {
    const first = group.events[0];

    const tool = childTool(first);

    const message = eventPayload(first, "agent.message");
    const marker = tool?.child_lifecycle;
    const origin = tool?.agent_origin ?? message?.agent_origin;

    // A follow-up reuses the thread. Its first action supersedes the previous
    // turn's outcome even when the parent emits no second spawn marker.
    if (!marker && origin) {
      if (nativeTurn && nativeTurn !== origin.turn_id) {
        lifecycle = undefined;
        ended = undefined;
      }

      nativeTurn = origin.turn_id;
      name ??= origin.name;
    }

    if (marker) {
      lifecycle = marker.kind;
      ended = marker.kind === "started" ? undefined : id;
      name = marker.name ?? name;
      assignment = group.summary ?? assignment;
    } else if (tool) {
      const { title, summary } = toolTitle(group.events);

      rows.push({
        id,
        timestamp,
        kind: "tool",
        text: [title, summary].filter(Boolean).join(" · "),
        ...(group.state === "failed" && { failed: true }),
      });
    } else if (message) {
      rows.push({
        id,
        timestamp,
        kind: message.phase === "final_answer" ? "result" : "message",
        text: message.text,
      });
    }
  }

  return {
    kind: "child",
    id: `child_${turn}_${thread}`,
    turn,
    event_id: lastEvent(events).id,
    name: childAgentName(thread, assignment || name),
    lifecycle,
    start: childStart(events),
    ended_event_id: ended,
    rows,
  };
}

/** Group by service turn and native thread before ordering events inside each child. */
export function childChatItems(provider: string, events: Event[]) {
  const items = new Map<number, ChatChild>();
  if (provider !== "codex") return items;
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
    items.set(child.events[0].id, childItem(child));
  }

  return items;
}
