import { eventPayload } from "../../../../../core/shared/events/payload.ts";
import type { Event } from "../../../../../core/shared/events/types.ts";
import type { ActivityGroup } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { windowTurnActivity } from "../../../../../core/shared/tasks/activity/activity-tail.ts";
import { busyStatuses } from "../../../../../core/shared/tasks/model.ts";
import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import type { ActivityView } from "../../../../../panel/features/tasks/activity/event-history.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";

/** The events Activity shows: the latest, or one turn's own. */
export type ActivityRange = ActivityView & {
  /** The turn shown on its own. Absent for the latest activity. */
  turn?: number;
  loading: boolean;
};

/**
 * Reads the range from the controller's turn focus. A turn the latest
 * activity holds whole comes from those events, as the service would read it.
 */
export function activityRange(task: Task, state: Snapshot): ActivityRange {
  const focus =
    state.activityFocus?.task === task.id ? state.activityFocus : undefined;

  const loading =
    state.loadingTaskHistory === task.id &&
    !state.events.some((event) => event.task_id === task.id);

  if (!focus) {
    return { events: state.events, dropped: state.droppedEvents, loading };
  }

  const { turn, range } = focus;

  if (range === "loading") return { turn, events: [], loading: true };
  if (range) return { turn, ...range, loading: false };

  // Only deliveries after the dropped ones mark the turn's bounds.
  const last = state.droppedEvents?.latestDeliveryId;

  const held =
    last === undefined
      ? state.events
      : state.events.filter((event) => event.id > last);

  const { events } = windowTurnActivity(held, turn, task.provider === "codex");

  return { turn, events, loading };
}

/**
 * The turns a reader can show on their own, newest first. A turn still in
 * progress stays in the latest activity, where it updates.
 */
export function rangeTurns(task: Task, focused?: number) {
  const active = busyStatuses.includes(task.status) ? task.turn : undefined;

  return Array.from(
    { length: task.turn },
    (_, index) => task.turn - index,
  ).filter((turn) => turn !== active || turn === focused);
}

/** The turn an event belongs to, when the range says. */
export function eventTurn(
  { turn, events, dropped }: ActivityRange,
  event: Event,
) {
  if (turn !== undefined) return turn;
  const own = event.data.service_turn;
  if (typeof own === "number") return own;

  // Dropped events can hold the start of the first turn shown.
  let current = dropped ? undefined : 1;

  for (const item of events) {
    if (item.id > event.id) break;
    current = eventPayload(item, "task.started")?.turn ?? current;
  }

  return current;
}

/** The native thread of a child agent's lifecycle marker or its own work. */
export function childThread(group: ActivityGroup) {
  const [first] = group.events;

  const tool =
    eventPayload(first, "tool.started") ??
    eventPayload(first, "tool.completed");

  const payload = tool ?? eventPayload(first, "agent.message");

  return tool?.child_lifecycle?.thread_id ?? payload?.agent_origin?.thread_id;
}
