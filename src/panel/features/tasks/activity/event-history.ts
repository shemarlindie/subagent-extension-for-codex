import {
  EVENT_TAIL_SIZE,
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
export type ActivityView = { events: Event[]; dropped?: DroppedSummary };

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
  if (turnCloseIndex(events, turn) === -1) return undefined;

  const previous = turnCloseIndex(events, turn - 1);

  if (previous !== -1) return events[previous + 1]?.id;

  return dropped ? undefined : events[0]?.id;
}

/** The cursor for the next page: the last event the view shows for the task. */
export function activityCursor(events: Event[], taskId: string) {
  return events.filter((event) => event.task_id === taskId).at(-1)?.id ?? 0;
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
  const recent = previous.events.filter((event) => event.task_id === taskId);
  const cursor = recent.at(-1)?.id ?? 0;
  const incoming = page.events.filter((event) => event.id > cursor);

  const events = incoming.length
    ? [...recent, ...incoming].slice(-EVENT_TAIL_SIZE)
    : recent;

  return { events, dropped: page.dropped };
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
