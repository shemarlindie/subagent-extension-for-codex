import type { MessageAttachment } from "../../../../../core/shared/attachments/model.ts";
import {
  activityRows,
  thinkingSpan,
} from "../../../../../core/shared/tasks/activity/activity-timeline.ts";
import {
  conversation,
  REQUEST_ID,
} from "../../../../../core/shared/tasks/conversation/messages.ts";
import { groupAttachments } from "../../../../../panel/features/tasks/activity/activity-row.ts";
import {
  describeDropped,
  EVENT_TAIL_SIZE,
} from "../../../../../panel/features/tasks/activity/event-history.ts";
import { messageAttachments } from "../../../../../panel/features/tasks/chat/chat-state.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Help, Loading } from "../../ui/feedback.tsx";
import { Marked } from "../../ui/marked.tsx";
import { RowBody, rowInset } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { CommandText } from "../chat/message.tsx";
import { ActivityGroupRow } from "./activity-group-row.tsx";
import { ActivityHeading } from "./activity-heading.tsx";

/** How many rows one drawing shows before the reader asks for more. */
const SHOWN_ROWS = 60;

/** Less than the room in a row's button, which already sets rows apart. */
const ROW_GAP = 0.4;

type InitialRequestProps = { task: Task; attachments?: MessageAttachment[] };

/** The task's first message, which is task data and has no recorded event. */
function InitialRequest({ task, attachments }: InitialRequestProps) {
  return (
    <Box flexDirection="column">
      <Box paddingLeft={rowInset()} paddingRight="xs" paddingY="xs">
        <Marked dot lines mark={<Dot tone="info" />}>
          <ActivityHeading
            title="Initial request"
            timestamp={task.created_at}
          />
        </Marked>
      </Box>
      <RowBody>
        <CommandText text={conversation(task, [])[0].text} />
        {attachments && (
          <MessageAttachments taskId={task.id} attachments={attachments} />
        )}
      </RowBody>
    </Box>
  );
}

type ShownEvents = ReturnType<typeof shownEvents>;

/** The events Activity shows: one turn's own, or the latest. */
function shownEvents(task: Task) {
  const { state } = view();

  const focus =
    state.activityFocus?.task === task.id ? state.activityFocus : undefined;

  const range = focus?.range;

  if (focus && range && range !== "loading") {
    return {
      turn: focus.turn,
      loading: false,
      events: range.events,
      dropped: range.dropped,
    };
  }

  return {
    ...(focus && range ? { turn: focus.turn } : {}),
    loading:
      range === "loading" ||
      (state.loadingTaskHistory === task.id &&
        !state.events.some((event) => event.task_id === task.id)),
    events: state.events,
    dropped: state.droppedEvents,
  };
}

/** Says that older events are missing, and what they were. */
function TrimmedNote({ turn, dropped }: Partial<ShownEvents>) {
  const tally = dropped ? describeDropped(dropped) : undefined;

  return (
    <Help>
      {[
        turn === undefined
          ? `Showing the most recent ${EVENT_TAIL_SIZE} events.`
          : `Showing the last ${EVENT_TAIL_SIZE} events of turn ${turn}.`,
        ...(tally ? [tally.headline] : []),
        ...(tally?.details.length ? [`${tally.details.join(" · ")}.`] : []),
      ].join(" ")}
    </Help>
  );
}

type EventContext = {
  events: ShownEvents["events"];
  attachments: ReturnType<typeof messageAttachments>;
  /** Whether the events run up to now, so the last one may be going on. */
  latest: boolean;
};

/** Draws the event rows, newest first, since a full drawing cuts its last text. */
function eventRows(
  task: Task,
  rows: ReturnType<typeof activityRows>,
  { events, attachments, latest }: EventContext,
) {
  const thinks = latest && task.status === "running" && !task.pending_input;

  return rows
    .toReversed()
    .map(({ group, timestamp }) => {
      const span = thinkingSpan(group, events);
      const files = groupAttachments(group, attachments);

      const completed = group.events.some(
        (event) => event.type === "task.completed",
      );

      return (
        <ActivityGroupRow
          group={group}
          timestamp={timestamp}
          thinking={thinks && span?.end === null}
          {...(span ? { span } : {})}
          {...(files ? { attachments: files } : {})}
          {...(completed ? { runtimeMs: task.runtime_ms } : {})}
        />
      );
    })
    .toReversed();
}

/** What the task did, oldest first, from its recorded events. */
export function Activity({ task }: { task: Task }) {
  const { controller, state, local } = view();
  const { turn, events, dropped, loading } = shownEvents(task);

  const banner = turn !== undefined && (
    <Box columnGap="sm" alignItems="center">
      <Text>
        {loading ? "Loading activity for" : "Showing activity for"}{" "}
        <Text weight="semibold">turn {turn}</Text>
      </Text>
      <Action
        id="activity-latest"
        label="Show latest activity"
        quiet
        onPress={() => controller.taskDetails.showLatest()}
      />
    </Box>
  );

  if (loading) {
    return (
      <Box flexDirection="column" gap="sm">
        {banner}
        <Loading label="Loading activity…" />
      </Box>
    );
  }

  const rows = activityRows(events, task.provider === "codex");
  const attachments = messageAttachments(state.chat, task.id);
  const trimmed = events.length === EVENT_TAIL_SIZE;
  const showRequest = !dropped && (turn === undefined || turn === 1);
  const requestFiles = attachments.get(REQUEST_ID);
  const shownKey = `activity-rows:${task.id}:${turn ?? ""}`;
  const shown = local.get(shownKey, SHOWN_ROWS);
  const first = Math.max(0, rows.length - shown);

  const drawn = eventRows(task, rows.slice(first), {
    events,
    attachments,
    latest: turn === undefined,
  });

  return (
    <Box flexDirection="column" gap={ROW_GAP}>
      {banner}
      {trimmed && <TrimmedNote turn={turn} dropped={dropped} />}
      {first > 0 && (
        <Box justifyContent="center">
          <Action
            id="activity-earlier"
            label="Show earlier activity"
            onPress={() => local.set(shownKey, shown + SHOWN_ROWS)}
          />
        </Box>
      )}
      {first === 0 && showRequest && (
        <InitialRequest
          task={task}
          {...(requestFiles ? { attachments: requestFiles } : {})}
        />
      )}
      {drawn.length || showRequest ? (
        drawn
      ) : (
        <Empty>No activity recorded yet.</Empty>
      )}
    </Box>
  );
}
