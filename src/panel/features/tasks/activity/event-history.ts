import {
  newestActivity,
  turnCloseIndex,
  type ActivityPage,
  type DroppedSummary,
} from "../../../../core/shared/tasks/activity/activity-tail.ts";
import type { Event } from "../../../app/state/types.ts";
import { formatDuration } from "../list/duration.ts";

export {
  type DroppedSummary,
  EVENT_TAIL_SIZE,
} from "../../../../core/shared/tasks/activity/activity-tail.ts";

/** The events and dropped tally the Activity tab shows for a task. */
export type ActivityView = {
  events: Event[];
  dropped?: DroppedSummary;
  cursor?: number;
};

/** A request to show one turn's activity, from a Chat outcome row. */
export type ActivityFocus = {
  task: string;
  turn: number;
  /** Counts requests, so asking for the same turn again scrolls to it again. */
  request: number;
  /**
   * The turn's own events, read when the latest activity does not hold all of
   * them. Absent when the turn shows in the latest activity.
   */
  range?: ActivityView | "loading";
};

/**
 * The id of a turn's first event when the view holds all of the turn: it has
 * ended there, and the previous turn closed there too or nothing was dropped.
 */
export function turnStart({ events, dropped }: ActivityView, turn: number) {
  // Only this suffix has every delivery needed to identify the turn boundaries.
  const lastDropped = dropped?.latestDeliveryId;

  const tail =
    lastDropped === undefined
      ? events
      : events.filter((event) => event.id > lastDropped);

  if (turnCloseIndex(tail, turn) === -1) return undefined;

  const previous = turnCloseIndex(tail, turn - 1);

  if (previous !== -1) return tail[previous + 1]?.id;

  return dropped ? undefined : tail[0]?.id;
}

/** Delivery progress belongs to the task whose events the panel holds. */
export function activityCursor(
  events: Event[],
  taskId: string,
  cursor?: number,
) {
  const last = events.at(-1);

  return last?.task_id === taskId ? (cursor ?? last.id) : 0;
}

/**
 * Merges a view's Activity page into the panel's. The page holds the
 * newest events after its requested cursor. Overlapping reads can repeat
 * events already shown, so only events after the current cursor append.
 * Keeping the last EVENT_TAIL_SIZE matches the service's window. The tally is
 * the service's own, so it replaces the previous one.
 */
export function mergeActivity(
  previous: ActivityView,
  taskId: string,
  page: ActivityPage,
): ActivityView {
  const recent = previous.events[0]?.task_id === taskId ? previous.events : [];
  const cursor = activityCursor(recent, taskId, previous.cursor);

  if (page.next_cursor !== undefined && page.next_cursor < cursor) {
    return previous;
  }

  const incoming = page.events.filter((event) => event.id > cursor);

  const events = incoming.length
    ? newestActivity([...recent, ...incoming], page.next_cursor !== undefined)
    : recent;

  return {
    events,
    dropped: page.dropped,
    cursor: page.next_cursor ?? events.at(-1)?.id ?? 0,
  };
}

const plural = (count: number, noun: string) =>
  `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

/** Readable lines for the note shown where the timeline's older rows were dropped. */
export function describeDropped(summary: DroppedSummary) {
  const elapsed = Date.parse(summary.to) - Date.parse(summary.from);

  const tools = Object.entries(summary.tools).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  const shown = tools.slice(0, 3).map(([name, n]) => `${name} ${n}`);
  const hidden = tools.length - shown.length;

  return {
    headline: `${plural(summary.count, "earlier event")}${
      elapsed >= 1000 ? ` over ${formatDuration(elapsed)}` : ""
    } not shown.`,
    details: [
      summary.toolCalls &&
        `${plural(summary.toolCalls, "tool call")} (${shown.join(", ")}${
          hidden > 0 ? `, +${hidden} more` : ""
        })`,
      summary.messages && plural(summary.messages, "message"),
      summary.failures && plural(summary.failures, "failure"),
      summary.retries &&
        `${summary.retries.toLocaleString()} ${summary.retries === 1 ? "retry" : "retries"}`,
    ].filter((part): part is string => Boolean(part)),
  };
}
