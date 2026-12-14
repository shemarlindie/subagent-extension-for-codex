import {
  lastEvent,
  type ActivityGroup,
} from "../../../../../core/shared/tasks/activity/activity-events.ts";
import type { activityRows } from "../../../../../core/shared/tasks/activity/activity-timeline.ts";
import type { ActivityGroupProps } from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Divider } from "../../ui/divider.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Help } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { CommandText } from "../chat/message.tsx";
import { PlanSteps } from "../chat/plan.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { showConversation } from "../inspector/navigation.ts";
import { ActivityContent } from "./activity-content.tsx";
import {
  ActivityGroupRow,
  groupHeading,
  rowPage,
  STATE_ICONS,
} from "./activity-group-row.tsx";
import {
  childThread,
  eventTurn,
  type ActivityRange,
} from "./activity-range.ts";
import { EventData } from "./event-data.tsx";
import { EventBody, EventSteps } from "./event-details.tsx";

/** The local page key the reader checks to leave the activity's end. */
const EVENT = "preview:event";

/** The open event page: a row's group, its recorded data, and where it opened from. */
type EventView = {
  group: string;
  /** The reader's position in the list before opening this event. */
  offset: number;
  raw?: true;
  /** The child agent's row whose activity listed this one. */
  from?: string;
};

export const shownEvent = () => view().local.get<EventView>(EVENT);

/** Opens an event page at its top, or returns to the activity list. */
export function openEvent(next?: Omit<EventView, "offset">) {
  const { local, reader, event } = view();
  const offset = shownEvent()?.offset ?? event.props.scroll.offset;
  local.navigate(EVENT, next && { ...next, offset });
  if (!next) reader.restorePosition(offset);
}

type ActivityRows = ReturnType<typeof activityRows>;

type RowProps = (row: ActivityRows[number]) => ActivityGroupProps;

const STATUS: Partial<Record<ActivityGroup["state"], string>> = {
  running: "Working",
  completed: "Completed",
  failed: "Failed",
  warning: "Warning",
};

/** How long a finished operation took, when it took a second or more. */
function duration({ kind, events }: ActivityGroup) {
  if (events.length < 2 || (kind !== "tool" && kind !== "operation")) return;
  const [first] = events;
  const last = lastEvent(events);

  const ms =
    Date.parse(last.occurred_at ?? last.timestamp) -
    Date.parse(first.occurred_at ?? first.timestamp);

  return ms >= 1000 ? formatDuration(ms) : undefined;
}

function Status({
  group,
  elapsed,
}: {
  group: ActivityGroup;
  elapsed?: string;
}) {
  const label = STATUS[group.state];
  const time = elapsed ?? duration(group);
  if (!label && !time) return null;

  return (
    <Box columnGap="sm" alignItems="center">
      {label && <Icon name={STATE_ICONS[group.state]} />}
      <Box flexGrow={1} flexShrink={1}>
        {label && <Text weight="medium">{label}</Text>}
      </Box>
      {time && <Help>{time}</Help>}
    </Box>
  );
}

type ChildActivityProps = {
  group: ActivityGroup;
  rows: ActivityRows;
  props: RowProps;
};

/** The rows of the child agent a lifecycle marker reports on. */
function ChildActivity({ group, rows, props }: ChildActivityProps) {
  const thread = childThread(group);

  const own = rows.filter(
    (row) =>
      !row.group.childLifecycle &&
      thread !== undefined &&
      childThread(row.group) === thread,
  );

  const page = rowPage(`activity-child:${group.id}`, own);

  return (
    <Box flexDirection="column" gap="xs">
      <Divider label="Activity" />
      {page.earlier && (
        <Box justifyContent="center">
          <Action
            id="child-earlier"
            label="Earlier events"
            quiet
            onPress={page.earlier}
          />
        </Box>
      )}
      {own.length ? (
        page.rows.map((row) => (
          <ActivityGroupRow
            {...props(row)}
            onPress={() => openEvent({ group: row.group.id, from: group.id })}
          />
        ))
      ) : (
        <Help>None of this agent’s activity is in the events shown.</Help>
      )}
    </Box>
  );
}

type GroupDetailsProps = Omit<ChildActivityProps, "group"> & {
  task: Task;
  shown: EventView;
  groupProps: ActivityGroupProps;
};

/** Everything a row records: its text, results, numbers and events. */
function GroupDetails({
  task,
  groupProps,
  rows,
  props,
  shown,
}: GroupDetailsProps) {
  const { group } = groupProps;
  const { row, elapsed } = groupHeading(groupProps);

  return (
    <Box flexDirection="column" gap="lg">
      <Box flexDirection="column" gap="sm">
        <Status group={group} {...(elapsed ? { elapsed } : {})} />
        {row.users.map(({ text }) => (
          <CommandText text={text} />
        ))}
        {row.summary &&
          (row.showsOwnText || group.kind !== "tool") &&
          (row.parentMessage || row.responseSummary ? (
            <WorkerMarkdown text={row.summary} />
          ) : (
            <Text>{row.summary}</Text>
          ))}
        {row.preview && <EventBody event={row.preview} />}
        {groupProps.attachments?.map((list) => (
          <MessageAttachments taskId={task.id} attachments={list} />
        ))}
        {row.plan && row.plan.steps.length > 0 && (
          <PlanSteps
            steps={row.plan.steps}
            {...(row.plan.changed ? { only: row.plan.changed } : {})}
          />
        )}
        {row.stats.length > 0 && <Help>{row.stats.join(" · ")}</Help>}
        {row.startedResponse && <Help>Started a response…</Help>}
        {row.content.map((item) => (
          <ActivityContent
            id={`activity:${item.id}`}
            content={item.content}
            markdown={item.markdown}
          />
        ))}
        {!row.showsOwnText && <EventSteps events={group.events} />}
      </Box>
      <NavRow
        id="event-data"
        icon="code"
        label="Event data"
        {...(group.events.length > 1
          ? { detail: `${group.events.length} events` }
          : {})}
        onPress={() => openEvent({ ...shown, raw: true })}
      />
      {group.childLifecycle !== undefined && (
        <ChildActivity group={group} rows={rows} props={props} />
      )}
    </Box>
  );
}

/** Leaves an event page for the activity list and the conversation. */
export const EventFooter = () => (
  <Box
    alignItems="center"
    justifyContent="space-between"
    flexWrap="wrap"
    columnGap="xs"
  >
    <Action
      id="event-activity"
      icon="back"
      label="Back to activity"
      quiet
      onPress={() => openEvent()}
    />
    <Action
      id="event-conversation"
      label="Conversation"
      onPress={showConversation}
    />
  </Box>
);

type EventPageProps = {
  task: Task;
  range: ActivityRange;
  rows: ActivityRows;
  props: RowProps;
  shown: EventView;
};

/** One row's own page, or its recorded data. */
export function EventPage({ task, range, rows, props, shown }: EventPageProps) {
  const row = rows.find((item) => item.group.id === shown.group);

  // Newer events can push a row out of the latest activity's window.
  if (!row) {
    return (
      <Page
        title="Event"
        subtitle={task.title}
        backLabel="Activity"
        onBack={() => openEvent()}
        footer={<EventFooter />}
      >
        <Empty>This event is no longer in the activity shown.</Empty>
      </Page>
    );
  }

  const { group } = row;
  const groupProps = props(row);
  const { title, time } = groupHeading(groupProps);
  const turn = eventTurn(range, group.events[0]);
  const when = [turn !== undefined && `Turn ${turn}`, time];
  const { raw, ...page } = shown;

  // Event data returns to its event, and a child's row to the child.
  const parent = shown.from ? { group: shown.from } : undefined;
  const back = () => openEvent(raw ? page : parent);
  const backLabel = parent ? "Child agent" : "Activity";

  return (
    <Page
      title={raw ? "Event data" : title}
      subtitle={(raw ? [title, ...when] : when).filter(Boolean).join(" · ")}
      backLabel={raw ? "Event" : backLabel}
      onBack={back}
      footer={<EventFooter />}
    >
      {raw ? (
        <EventData events={group.events} />
      ) : (
        <GroupDetails
          task={task}
          groupProps={groupProps}
          rows={rows}
          props={props}
          shown={shown}
        />
      )}
    </Page>
  );
}
