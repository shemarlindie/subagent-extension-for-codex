import { memo, useContext } from "react";

import type { MessageAttachment } from "../../../../core/shared/attachments/model.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import {
  lastEvent,
  type ActivityGroup,
} from "../../../../core/shared/tasks/activity/activity-events.ts";
import {
  groupActivity,
  thinkingSpan,
} from "../../../../core/shared/tasks/activity/activity-timeline.ts";
import { REQUEST_ID } from "../../../../core/shared/tasks/conversation/messages.ts";
import { ControllerContext } from "../../../app/state/controller-context.tsx";
import type { Event, Task } from "../../../app/state/types.ts";
import { ScrollLatestButton } from "../../../shared/components/scroll-latest-button/scroll-latest-button.tsx";
import type { UserDateTimePreferences } from "../../../shared/utils/user-date-time.ts";
import type { ReadingState } from "../evidence/reading-state.ts";
import { useReadingScroll } from "../evidence/use-reading-scroll.ts";
import { ActivityGroupCard } from "./activity-group-card.tsx";
import {
  describeDropped,
  EVENT_TAIL_SIZE,
  type DroppedSummary,
} from "./event-history.ts";
import { TaskRequestActivity } from "./task-request-activity.tsx";
import { Timeline } from "./timeline.tsx";

export { EventDetails } from "./event-details.tsx";

function DroppedNote({ summary }: { summary: DroppedSummary }) {
  const { headline, details } = describeDropped(summary);

  return (
    <>
      {" "}
      {headline}
      {details.length > 0 && <span> {details.join(" · ")}.</span>}
    </>
  );
}

interface EventListProps {
  task?: Task;
  events: Event[];
  reading?: ReadingState;
  active?: boolean;
  runtimeMs?: number;
  /** What fell off the front of `events`, tallied by the event reader. */
  dropped?: DroppedSummary;
  /** The task's message attachments by message id. */
  attachments?: ReadonlyMap<string, MessageAttachment[]>;
  /** The worker is mid-turn, so a thinking row with nothing after it is still going. */
  running?: boolean;
  /** The host's locale and time zone, which Chat's timestamps follow too. */
  preferences?: UserDateTimePreferences;
  /** The turn whose own events these are, rather than the latest activity. */
  turn?: number;
  /** An event whose row to bring to the top; a new request asks again. */
  focus?: ActivityRowFocus;
}

type ActivityRowFocus = { eventId: number; request: number };

/**
 * The attachments of each message a row shows. Messages with the same text
 * share a row, and each keeps its own list, since positions count within one
 * message.
 */
function groupAttachments(
  group: ActivityGroup,
  attachments: ReadonlyMap<string, MessageAttachment[]> | undefined,
) {
  const attached = group.events.flatMap((event) => {
    const id = eventPayload(event, "task.instruction")?.message_id;
    const list = id && attachments?.get(id);

    return list ? [list] : [];
  });

  return attached.length ? attached : undefined;
}

// Polls keep the same events array when nothing changed, so a hidden tab skips work.
export const EventList = memo(function EventList({
  task,
  events,
  reading,
  active = true,
  running = false,
  runtimeMs,
  dropped,
  attachments,
  preferences,
  turn,
  focus,
}: EventListProps) {
  const controller = useContext(ControllerContext);
  const started = performance.now();

  // Oldest first, like Chat; progress moves an operation to the end.
  const groups = groupActivity(events).sort(
    (a, b) => lastEvent(a.events).id - lastEvent(b.events).id,
  );

  controller?.timing.observe(
    turn === undefined ? "activity_latest" : "activity_turn",
    "group",
    performance.now() - started,
    { rows: events.length, groups: groups.length },
  );

  const trimmed = events.length === EVENT_TAIL_SIZE;

  const showRequest = Boolean(
    task && !dropped && (turn === undefined || turn === 1),
  );

  const ready = events.length > 0 || showRequest;

  // Progress moves an operation's row, so the first row ending at or after
  // the event is where that event's part of the timeline begins.
  const focusGroup =
    focus &&
    groups.find((group) => lastEvent(group.events).id >= focus.eventId);

  const { viewportRef, pinned, scrollToLatest } = useReadingScroll({
    reading,
    active,
    ready,
    itemAttribute: "data-activity-id",
    animateRows: true,
    focus: focusGroup && {
      id:
        showRequest && task && focusGroup === groups[0]
          ? `activity-${task.id}-request`
          : focusGroup.id,
      request: focus.request,
    },
  });

  return (
    <section className="activity-timeline" aria-label="Worker activity">
      <div
        ref={viewportRef}
        className="activity-viewport"
        tabIndex={0}
        role="region"
        aria-label="Activity history"
      >
        {/* Sits where the rail fades in, since the oldest rows are the ones dropped. */}
        {trimmed && (
          <p className="help activity-trimmed-note">
            <span className="activity-trimmed-lead">
              {turn === undefined
                ? `Showing the most recent ${EVENT_TAIL_SIZE} events.`
                : `Showing the last ${EVENT_TAIL_SIZE} events of turn ${turn}.`}
            </span>
            {dropped && dropped.task_id === events[0]?.task_id && (
              <DroppedNote summary={dropped} />
            )}
          </p>
        )}
        {groups.length || showRequest ? (
          <Timeline trimmed={trimmed}>
            {showRequest && task && (
              <TaskRequestActivity
                task={task}
                attachments={attachments?.get(REQUEST_ID)}
                last={groups.length === 0}
                preferences={preferences}
              />
            )}
            {groups.map((group, index) => {
              const span = thinkingSpan(group, events);

              // Each card gets only the task state it shows, so a status or
              // runtime change renders the rows it affects.
              return (
                <ActivityGroupCard
                  key={group.id}
                  group={group}
                  first={index === 0 && !showRequest}
                  last={index === groups.length - 1}
                  span={span}
                  attachments={groupAttachments(group, attachments)}
                  thinking={running && span?.end === null}
                  runtimeMs={
                    group.events.some(
                      (event) => event.type === "task.completed",
                    )
                      ? runtimeMs
                      : undefined
                  }
                  preferences={preferences}
                />
              );
            })}
          </Timeline>
        ) : (
          <p className="help activity-empty">No activity recorded yet.</p>
        )}
      </div>
      <ScrollLatestButton
        show={ready && !pinned}
        direction="down"
        label={
          turn === undefined
            ? "Scroll to latest activity"
            : `Scroll to the end of turn ${turn}`
        }
        className="activity-scroll-latest"
        onClick={scrollToLatest}
      />
    </section>
  );
});
