import type { Event } from "../../../../../core/shared/events/types.ts";
import { activityFailed } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import {
  eventTitle,
  eventToolNames,
  responsePreview,
} from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import {
  eventBody,
  type ResultPreviewProps,
} from "../../../../../panel/features/tasks/activity/event-fields.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import { ActivityContent } from "./activity-content.tsx";

/** A result's first or last lines, with the rest one press away. */
function ResultPreview({
  id,
  text,
  format = "markdown",
  pageUrl,
}: ResultPreviewProps & { id: string }) {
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

  const { preview, title, content, markdown, error, prose, fields } =
    eventBody(event);

  if (preview) return <ResultPreview id={id} {...preview} />;

  return (
    <Box flexDirection="column">
      {title && <Help>{title}</Help>}
      {content !== undefined && (
        <ActivityContent
          id={id}
          content={content}
          markdown={markdown ?? false}
        />
      )}
      {error !== undefined && <Failure>{error}</Failure>}
      {prose?.map((text, index) => (
        <ActivityContent id={`${id}:${index}`} content={text} />
      ))}
      {fields !== undefined && <ValueView value={fields} />}
    </Box>
  );
}

/** Each event behind a row with what it says, oldest first. */
export function EventSteps({ events }: { events: Event[] }) {
  const tools = eventToolNames(events);

  return (
    <Box flexDirection="column" gap="sm">
      {events.map((event) => {
        if (event.type === "tool.started" || event.type === "tool.completed") {
          return <EventBody event={event} />;
        }

        const failed = activityFailed(event);

        return (
          <Box flexDirection="column">
            <Text weight="medium" {...(failed ? { color: "error" } : {})}>
              {eventTitle(event, failed, tools)}
            </Text>
            <EventBody event={event} />
          </Box>
        );
      })}
    </Box>
  );
}
