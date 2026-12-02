import { eventPayload } from "../../events/payload.ts";
import type { Event } from "../../events/types.ts";
import { activityFailed, activityKind } from "./activity-events.ts";

/** How many of a task's newest events its activity shows; older ones are tallied. */
export const EVENT_TAIL_SIZE = 200;

type ActivityTime = Pick<Event, "id" | "timestamp" | "occurred_at">;

/** Compare normalized UTC times, using delivery order for simultaneous events. */
export function compareActivityTime(a: ActivityTime, b: ActivityTime) {
  const first = a.occurred_at ?? a.timestamp;
  const second = b.occurred_at ?? b.timestamp;

  if (first < second) return -1;
  if (first > second) return 1;

  return a.id - b.id;
}

/** Grouping and turn boundaries consume the selected window in delivery order. */
export function newestActivity(events: Event[], codex: boolean) {
  if (!codex || events.length <= EVENT_TAIL_SIZE) {
    return events.slice(-EVENT_TAIL_SIZE);
  }

  return events
    .toSorted(compareActivityTime)
    .slice(-EVENT_TAIL_SIZE)
    .sort((a, b) => a.id - b.id);
}

/** What fell off the front of a task's activity once it outgrew the tail. */
export type DroppedSummary = {
  task_id: string;
  count: number;
  /** Every delivery after this ID is still in the chronological window. */
  latestDeliveryId?: number;
  /** Timestamps of the first and last dropped event. */
  from: string;
  to: string;
  toolCalls: number;
  /** Tool calls by tool name. */
  tools: Record<string, number>;
  messages: number;
  failures: number;
  retries: number;
};

/**
 * A view's Activity: the newest events after a cursor, and a tally of the
 * older events outside the window.
 */
export type ActivityPage = {
  events: Event[];
  /** Latest delivered ID, including events outside the chronological window. */
  next_cursor?: number;
  /** Absent when no event has fallen outside the window. */
  dropped?: DroppedSummary;
};

/** Tally dropped events onto a running summary without mutating the previous one. */
export function addDropped(
  previous: DroppedSummary | undefined,
  dropped: Event[],
  codex = false,
): DroppedSummary | undefined {
  const [first] = dropped;
  if (!first) return previous;

  const firstTime = (codex && first.occurred_at) || first.timestamp;

  const summary: DroppedSummary = previous
    ? { ...previous, tools: { ...previous.tools } }
    : {
        task_id: first.task_id,
        count: 0,
        from: firstTime,
        to: firstTime,
        toolCalls: 0,
        tools: {},
        messages: 0,
        failures: 0,
        retries: 0,
      };

  for (const event of dropped) {
    summary.count++;

    if (codex) {
      summary.latestDeliveryId = Math.max(
        summary.latestDeliveryId ?? 0,
        event.id,
      );

      const time = event.occurred_at ?? event.timestamp;
      if (time < summary.from) summary.from = time;
      if (time > summary.to) summary.to = time;
    } else {
      summary.to = event.timestamp;
    }

    const started = eventPayload(event, "tool.started");

    if (started) {
      summary.toolCalls++;

      const name = started.name ?? "Tool";

      summary.tools[name] = (summary.tools[name] ?? 0) + 1;
    }

    const message = eventPayload(event, "agent.message");

    if (message) summary.messages++;

    if (activityFailed(event)) summary.failures++;
    if (activityKind(event) === "api_retry") summary.retries++;
  }

  return summary;
}

/** Mirrors the service's Activity reads for fixtures. */
export function windowActivity(
  events: Event[],
  after = 0,
  codex = false,
): ActivityPage {
  // Choose the window before filtering so polling and reopening agree.
  const ordered = codex ? events.toSorted(compareActivityTime) : events;
  const start = Math.max(0, ordered.length - EVENT_TAIL_SIZE);
  const dropped = addDropped(undefined, ordered.slice(0, start), codex);
  const visible = ordered.slice(start).filter((event) => event.id > after);

  return {
    events: codex ? visible.sort((a, b) => a.id - b.id) : visible,
    ...(codex && { next_cursor: events.at(-1)?.id ?? 0 }),
    ...(dropped && { dropped }),
  };
}

/**
 * app_get_turn_activity's result: one turn's events, after the previous
 * turn closed through this turn's close, windowed and tallied like a page.
 */
export type TurnActivityPage = ActivityPage & { turn: number };

/**
 * The task status events that close a turn. The service writes one after
 * `task.turn_ended`, with any queue changes between, in the same transaction.
 */
export const TURN_CLOSING_EVENTS = [
  "task.completed",
  "task.failed",
  "task.interrupted",
  "task.queued",
];

/** Events that begin something else, so a closing event can't follow them. */
export const TURN_CLOSE_STOPS = ["task.started", "task.turn_ended"];

const isTurnEnded = (event: Event, turn: number) =>
  eventPayload(event, "task.turn_ended")?.turn === turn;

/**
 * The index of the event that closes a turn: its closing status event, or
 * its `task.turn_ended` when none follows; -1 when the turn has not ended.
 */
export function turnCloseIndex(events: Event[], turn: number) {
  const ended = events.findIndex((event) => isTurnEnded(event, turn));
  if (ended === -1) return -1;

  for (const [i, event] of events.entries()) {
    if (i <= ended) continue;
    if (TURN_CLOSE_STOPS.includes(event.type)) break;
    if (TURN_CLOSING_EVENTS.includes(event.type)) return i;
  }

  return ended;
}

/**
 * One turn's activity from an in-memory log. Matches the service's reads, for
 * fixtures. A turn that has not ended runs to the end of the log.
 */
export function windowTurnActivity(
  events: Event[],
  turn: number,
  codex = false,
): TurnActivityPage {
  const previous = turnCloseIndex(events, turn - 1);
  const end = turnCloseIndex(events, turn);

  const range = events.filter((event, index) => {
    if (codex && typeof event.data.service_turn === "number") {
      return event.data.service_turn === turn;
    }

    return index > previous && (end === -1 || index <= end);
  });

  const { events: visible, dropped } = windowActivity(range, 0, codex);

  return { turn, events: visible, ...(dropped && { dropped }) };
}
