import type { Event } from "../../../../../core/shared/events/types.ts";
import {
  activityFailed,
  type ActivityGroup,
} from "../../../../../core/shared/tasks/activity/activity-events.ts";
import {
  eventTitle,
  eventToolNames,
  formatActivityTime,
} from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Code, Text } from "../../ui/elements.ts";
import { Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

/** How much of an event's raw data one drawing shows. */
const RAW_CHARS = 12_000;

function Json({ value }: { value: unknown }) {
  const text = JSON.stringify(value ?? null, null, 2);

  return (
    <Box flexDirection="column">
      <Code source={text.slice(0, RAW_CHARS)} language="json" />
      {text.length > RAW_CHARS && (
        <Help>{`${text.length - RAW_CHARS} more characters`}</Help>
      )}
    </Box>
  );
}

type OriginalResponseResult = { available: boolean; original?: unknown };

/** The provider's own response, read when its event's data opens. */
function OriginalResponse({ event }: { event: Event }) {
  const { controller, local } = view();

  const read = local.load(`preview:original:${event.task_id}:${event.id}`, () =>
    controller.tool<OriginalResponseResult>("app_get_original_response", {
      task_id: event.task_id,
      response_ref: event.data.response_ref,
    }),
  );

  const content = () => {
    if (read.loading) return <Loading label="Loading original response…" />;

    return read.value?.available ? (
      <Json value={read.value.original} />
    ) : (
      <Help>Original response unavailable.</Help>
    );
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Text weight="medium">Original response</Text>
      {content()}
    </Box>
  );
}

/** One event's recorded data and the provider response it refers to. */
const Recorded = ({ event }: { event: Event }) => (
  <Box flexDirection="column" gap="xs">
    <Help>{event.type}</Help>
    <Json value={event.data} />
    {typeof event.data.response_ref === "string" && (
      <OriginalResponse event={event} />
    )}
  </Box>
);

/**
 * The recorded data of every event behind a row, newest first. With more than
 * one, each opens on its own so a long stream stays light.
 */
export function EventData({ events }: { events: ActivityGroup["events"] }) {
  const { host } = view().state;

  if (events.length === 1) return <Recorded event={events[0]} />;

  const tools = eventToolNames(events);

  return (
    <Box flexDirection="column" gap="sm">
      <Help>{events.length} events</Help>
      {events.toReversed().map((event, index) => (
        <Disclosure
          id={`raw:${event.task_id}:${event.id}`}
          title={`${eventTitle(event, activityFailed(event), tools)} · ${formatActivityTime(event.timestamp, host)}`}
          quiet
          initiallyOpen={index === 0}
          content={() => <Recorded event={event} />}
        />
      ))}
    </Box>
  );
}
