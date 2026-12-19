import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import { activityPresentation } from "../../../../core/shared/providers/activity/presentation.ts";
import {
  compactionSummary,
  replyText,
} from "../../../../core/shared/tasks/activity/activity-events.ts";
import { fieldLabel, scalarText } from "../../../../core/shared/text.ts";
import type { Event } from "../../../app/state/types.ts";

/** Fields that identify or wrap an event, which its details leave out. */
const ENVELOPE = new Set([
  "raw_response",
  "response_ref",
  "activity",
  "type",
  "subtype",
  "uuid",
  "session_id",
  "parent_tool_use_id",
]);

/** Fields whose text reads as prose, in the order they show. */
const PROSE = [
  "text",
  "summary",
  "description",
  "suggestion",
  "result",
  "content",
];

/** An event's prose, then its other fields, for events without their own view. */
function eventFields({ type, data }: Event) {
  const entries = Object.entries(data).filter(
    ([key]) =>
      !ENVELOPE.has(key) &&
      !(type === "agent.completed" && key === "result") &&
      !(key === "total_cost_usd" && data.cost_usd !== undefined),
  );

  const fields = Object.fromEntries(entries);
  const prose = PROSE.filter((key) => typeof fields[key] === "string");

  return {
    prose: prose.map((key) => fields[key]),
    fields: Object.fromEntries(entries.filter(([key]) => !prose.includes(key))),
  };
}

export type ResultPreviewProps = {
  text: string;
  format?: EventPayloadMap["tool.completed"]["preview"];
  pageUrl?: string | undefined;
};

type EventBody = {
  preview?: ResultPreviewProps;
  title?: string;
  content?: unknown;
  markdown?: boolean;
  error?: string | undefined;
  fields?: unknown;
  prose?: unknown[];
};

/** The content each panel shows for an event, in reading order. */
export function eventBody(event: Event): EventBody {
  const message =
    eventPayload(event, "agent.message") ??
    eventPayload(event, "agent.content");

  if (message) {
    return {
      content: message.content ?? message.text,
      markdown: message.role !== "user",
    };
  }

  const text = replyText(event) ?? compactionSummary(event);
  if (text !== undefined) return { preview: { text } };

  const started = eventPayload(event, "tool.started");
  if (started) return { fields: started.input };
  const completed = eventPayload(event, "tool.completed");

  if (completed) {
    const { content, preview, page_url } = completed;

    return preview && typeof content === "string"
      ? { preview: { text: content, format: preview, pageUrl: page_url } }
      : { content };
  }

  const { stream, body } = activityPresentation(event);

  if (stream) {
    const title = fieldLabel(stream.title ?? "Streaming");

    return stream.content
      ? { title, content: stream.content, markdown: true }
      : { title, fields: stream.details };
  }

  if (body) {
    return {
      content: body.content,
      markdown: body.role !== "user",
      error: body.error == null ? undefined : scalarText(body.error),
    };
  }

  return eventFields(event);
}
