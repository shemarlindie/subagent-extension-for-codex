import { useState } from "react";

import { activityFailed } from "../../../../core/shared/tasks/activity/activity-events.ts";
import type { Event } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { JsonTree } from "../../../shared/components/json-tree/json-tree.tsx";
import { MarkdownView } from "../../file-preview/markdown/markdown-view.tsx";
import { StructuredValue } from "../shared/structured-value.tsx";
import { ActivityContent } from "./activity-content.tsx";
import {
  eventTitle,
  eventToolNames,
  RESPONSE_PREVIEW_LENGTH,
  responsePreview,
} from "./activity-utils.ts";
import { eventBody, type ResultPreviewProps } from "./event-fields.ts";
import { EVENT_TAIL_SIZE } from "./event-history.ts";
import { OriginalResponseDetails } from "./original-response-details.tsx";

interface EventDataProps {
  event: Event;
  defaultOpen?: boolean;
}

function EventData({ event, defaultOpen }: EventDataProps) {
  const [open, setOpen] = useState(defaultOpen ?? false);

  return (
    <details
      className="activity-raw"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Event data</summary>
      {open && <JsonTree value={event.data} />}
      {open && typeof event.data.response_ref === "string" && (
        <OriginalResponseDetails
          key={`${event.task_id}/${event.id}`}
          event={event}
        />
      )}
    </details>
  );
}

function ResultPreview({
  text,
  format = "markdown",
  pageUrl,
}: ResultPreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const [cut, setCut] = useState(false);
  const markdown = format === "markdown";
  const preview = responsePreview(text, format === "tail");
  const shortened = markdown ? cut : preview !== text;

  return (
    <>
      {markdown ? (
        // Markdown shortens after rendering, so a cut never shows its syntax.
        <div className="activity-markdown">
          <MarkdownView
            content={text}
            maxLength={expanded ? undefined : RESPONSE_PREVIEW_LENGTH}
            onCut={setCut}
          />
        </div>
      ) : (
        <ActivityContent content={expanded ? text : preview} />
      )}
      {pageUrl && (
        <p className="activity-text activity-group-secondary">{pageUrl}</p>
      )}
      {shortened && (
        <Button
          variant="text"
          underline
          className="activity-reply-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Less" : "More"}
        </Button>
      )}
    </>
  );
}

export function EventBody({ event }: { event: Event }) {
  const { preview, title, content, markdown, error, prose, fields } =
    eventBody(event);

  if (preview) return <ResultPreview {...preview} />;

  return (
    <>
      {title && <p className="muted">{title}</p>}
      {content !== undefined && (
        <ActivityContent content={content} markdown={markdown ?? false} />
      )}
      {error !== undefined && <p className="error">{error}</p>}
      {prose?.map((text, index) => (
        <ActivityContent key={index} content={text} />
      ))}
      {fields !== undefined && <StructuredValue value={fields} />}
    </>
  );
}

interface EventDetailsProps {
  events: Event[];
  rawOnly?: boolean;
  /** Opens the newest entry present at mount. Later arrivals start closed. */
  expandNewestRaw?: boolean;
}

/** `rawOnly` hides content already shown by the group. */
export function EventDetails({
  events,
  rawOnly,
  expandNewestRaw = rawOnly,
}: EventDetailsProps) {
  const [initialNewestId] = useState(() => events.at(-1)?.id);

  const tools = eventToolNames(events);

  return (
    <>
      {events.length === EVENT_TAIL_SIZE && (
        <p className="help">
          Showing the most recent {EVENT_TAIL_SIZE} events.
        </p>
      )}
      {[...events].reverse().map((event) => {
        const failed = activityFailed(event);

        return (
          <article
            key={event.id}
            className={`event${failed ? " activity-error" : ""}`}
          >
            <div className="activity-body">
              {!rawOnly && (
                <>
                  <strong>{eventTitle(event, failed, tools)}</strong>
                  <EventBody event={event} />
                </>
              )}
              <EventData
                event={event}
                defaultOpen={expandNewestRaw && event.id === initialNewestId}
              />
            </div>
          </article>
        );
      })}
    </>
  );
}
