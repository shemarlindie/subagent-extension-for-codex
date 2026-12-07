import { useState } from "react";

import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import { activityPresentation } from "../../../../core/shared/providers/activity/presentation.ts";
import {
  activityFailed,
  compactionSummary,
  replyText,
} from "../../../../core/shared/tasks/activity/activity-events.ts";
import { fieldLabel, scalarText } from "../../../../core/shared/text.ts";
import type { Event } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { JsonTree } from "../../../shared/components/json-tree/json-tree.tsx";
import { MarkdownView } from "../../file-preview/markdown/markdown-view.tsx";
import { StructuredValue } from "../shared/structured-value.tsx";
import { ActivityContent } from "./activity-content.tsx";
import {
  eventTitle,
  RESPONSE_PREVIEW_LENGTH,
  responsePreview,
} from "./activity-utils.ts";
import { EVENT_TAIL_SIZE } from "./event-history.ts";
import { OriginalResponseDetails } from "./original-response-details.tsx";

const envelope = new Set([
  "raw_response",
  "response_ref",
  "activity",
  "type",
  "subtype",
  "uuid",
  "session_id",
  "parent_tool_use_id",
]);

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
}: {
  text: string;
  format?: NonNullable<EventPayloadMap["tool.completed"]["preview"]>;
  pageUrl?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [cut, setCut] = useState(false);
  const markdown = format === "markdown";
  const preview = markdown ? text : responsePreview(text, format === "tail");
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
        <ActivityContent content={expanded ? text : preview} markdown={false} />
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
  const data = event.data;

  const message =
    eventPayload(event, "agent.message") ??
    eventPayload(event, "agent.content");

  if (message) {
    return (
      <ActivityContent
        content={message.content ?? message.text}
        markdown={message.role !== "user"}
      />
    );
  }

  const preview = replyText(event) ?? compactionSummary(event);

  if (preview !== undefined) {
    return <ResultPreview text={preview} />;
  }

  const toolStarted = eventPayload(event, "tool.started");

  if (toolStarted) {
    return <StructuredValue value={toolStarted.input} />;
  }

  const toolCompleted = eventPayload(event, "tool.completed");

  if (toolCompleted) {
    if (toolCompleted.preview && typeof toolCompleted.content === "string") {
      return (
        <ResultPreview
          text={toolCompleted.content}
          format={toolCompleted.preview}
          pageUrl={toolCompleted.page_url}
        />
      );
    }

    return <ActivityContent content={toolCompleted.content} />;
  }

  const presentation = activityPresentation(event);

  if (presentation.stream) {
    const stream = presentation.stream;

    return (
      <>
        <p className="muted">{fieldLabel(stream.title ?? "Streaming")}</p>
        {stream.content ? (
          <ActivityContent content={stream.content} markdown />
        ) : (
          <StructuredValue value={stream.details} />
        )}
      </>
    );
  }

  if (presentation.body) {
    return (
      <>
        {/* The worker's messages are Markdown; user messages carry tool results. */}
        <ActivityContent
          content={presentation.body.content}
          markdown={presentation.body.role !== "user"}
        />
        {presentation.body.error != null && (
          <p className="error">{scalarText(presentation.body.error)}</p>
        )}
      </>
    );
  }

  const proseKeys = [
    "text",
    "summary",
    "description",
    "suggestion",
    "result",
    "content",
  ];

  const prose = proseKeys.filter(
    (key) =>
      typeof data[key] === "string" &&
      !(event.type === "agent.completed" && key === "result"),
  );

  return (
    <>
      {prose.map((key) => (
        <ActivityContent key={key} content={data[key]} />
      ))}
      <StructuredValue
        value={Object.fromEntries(
          Object.entries(data).filter(
            ([key]) =>
              !envelope.has(key) &&
              !prose.includes(key) &&
              !(event.type === "agent.completed" && key === "result") &&
              !(key === "total_cost_usd" && data.cost_usd !== undefined),
          ),
        )}
      />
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

  const toolNames = new Map(
    events.flatMap((event) => {
      const tool = eventPayload(event, "tool.started");

      return tool?.id ? [[tool.id, tool.name ?? "Tool"]] : [];
    }),
  );

  return (
    <>
      {events.length === EVENT_TAIL_SIZE && (
        <p className="help">
          Showing the most recent {EVENT_TAIL_SIZE} events.
        </p>
      )}
      {[...events].reverse().map((event) => {
        const id = eventPayload(event, "tool.completed")?.id;
        const failed = activityFailed(event);

        return (
          <article
            key={event.id}
            className={`event${failed ? " activity-error" : ""}`}
          >
            <div className="activity-body">
              {!rawOnly && (
                <>
                  <strong>
                    {eventTitle(
                      event,
                      failed,
                      id ? toolNames.get(id) : undefined,
                    )}
                  </strong>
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
