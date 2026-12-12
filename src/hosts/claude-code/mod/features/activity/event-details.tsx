import type { EventPayloadMap } from "../../../../../core/shared/events/event-contract.ts";
import { eventPayload } from "../../../../../core/shared/events/payload.ts";
import type { Event } from "../../../../../core/shared/events/types.ts";
import { activityPresentation } from "../../../../../core/shared/providers/activity/presentation.ts";
import {
  activityFailed,
  compactionSummary,
  replyText,
} from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { fieldLabel, scalarText } from "../../../../../core/shared/text.ts";
import {
  eventTitle,
  responsePreview,
} from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { eventFields } from "../../../../../panel/features/tasks/activity/event-fields.ts";
import { Action } from "../../ui/action.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Code, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import { ActivityContent } from "./activity-content.tsx";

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

type ResultPreviewProps = {
  id: string;
  text: string;
  format?: NonNullable<EventPayloadMap["tool.completed"]["preview"]>;
  pageUrl?: string;
};

/** A result's first or last lines, with the rest one press away. */
function ResultPreview({
  id,
  text,
  format = "markdown",
  pageUrl,
}: ResultPreviewProps) {
  const { local } = view();
  const key = `open:result:${id}`;
  const expanded = local.get(key, false);
  const preview = responsePreview(text, format === "tail");

  return (
    <Box flexDirection="column">
      {expanded || preview === text ? (
        <ActivityContent
          id={id}
          content={text}
          markdown={format === "markdown"}
        />
      ) : (
        <Text>{preview}</Text>
      )}
      {pageUrl && <Help>{pageUrl}</Help>}
      {preview !== text && (
        <Box>
          <Action
            id={key}
            label={expanded ? "Less" : "More"}
            quiet
            onPress={() => local.toggle(key)}
          />
        </Box>
      )}
    </Box>
  );
}

/** What one event says, in the form its type calls for. */
export function EventBody({ event }: { event: Event }) {
  const id = `event:${event.id}`;

  const message =
    eventPayload(event, "agent.message") ??
    eventPayload(event, "agent.content");

  if (message) {
    return (
      <ActivityContent
        id={id}
        content={message.content ?? message.text}
        markdown={message.role !== "user"}
      />
    );
  }

  const preview = replyText(event) ?? compactionSummary(event);
  if (preview !== undefined) return <ResultPreview id={id} text={preview} />;

  const started = eventPayload(event, "tool.started");
  if (started) return <ValueView value={started.input} />;
  const completed = eventPayload(event, "tool.completed");

  if (completed) {
    return completed.preview && typeof completed.content === "string" ? (
      <ResultPreview
        id={id}
        text={completed.content}
        format={completed.preview}
        {...(completed.page_url ? { pageUrl: completed.page_url } : {})}
      />
    ) : (
      <ActivityContent id={id} content={completed.content} />
    );
  }

  const { stream, body } = activityPresentation(event);

  if (stream) {
    return (
      <Box flexDirection="column">
        <Help>{fieldLabel(stream.title ?? "Streaming")}</Help>
        {stream.content ? (
          <ActivityContent id={id} content={stream.content} markdown />
        ) : (
          <ValueView value={stream.details} />
        )}
      </Box>
    );
  }

  if (body) {
    return (
      <Box flexDirection="column">
        <ActivityContent
          id={id}
          content={body.content}
          markdown={body.role !== "user"}
        />
        {body.error != null && <Failure>{scalarText(body.error)}</Failure>}
      </Box>
    );
  }

  const { prose, fields } = eventFields(event);

  return (
    <Box flexDirection="column">
      {prose.map((text, index) => (
        <ActivityContent id={`${id}:${index}`} content={text} />
      ))}
      <ValueView value={fields} />
    </Box>
  );
}

type EventDetailsProps = {
  events: Event[];
  /** Leaves out content the row already shows. */
  rawOnly: boolean;
};

/** Every event behind a row, newest first, with its recorded data. */
export function EventDetails({ events, rawOnly }: EventDetailsProps) {
  const toolNames = new Map(
    events.flatMap((event) => {
      const tool = eventPayload(event, "tool.started");

      return tool?.id ? [[tool.id, tool.name ?? "Tool"]] : [];
    }),
  );

  return (
    <Box flexDirection="column" gap="sm">
      {events.toReversed().map((event, index) => {
        const failed = activityFailed(event);
        const id = eventPayload(event, "tool.completed")?.id;

        return (
          <Box flexDirection="column">
            {!rawOnly && (
              <Text weight="medium" {...(failed ? { color: "error" } : {})}>
                {eventTitle(event, failed, id ? toolNames.get(id) : undefined)}
              </Text>
            )}
            {!rawOnly && <EventBody event={event} />}
            <Disclosure
              id={`raw:${event.task_id}:${event.id}`}
              title="Event data"
              quiet
              initiallyOpen={index === 0}
              content={() => (
                <Box flexDirection="column" gap="xs">
                  <Json value={event.data} />
                  {typeof event.data.response_ref === "string" && (
                    <OriginalResponse event={event} />
                  )}
                </Box>
              )}
            />
          </Box>
        );
      })}
    </Box>
  );
}
