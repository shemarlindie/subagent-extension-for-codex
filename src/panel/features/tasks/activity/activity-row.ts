import type { MessageAttachment } from "../../../../core/shared/attachments/model.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import {
  compactionSummary,
  replyText,
  type ActivityGroup,
} from "../../../../core/shared/tasks/activity/activity-events.ts";
import { thinkingSpan } from "../../../../core/shared/tasks/activity/activity-timeline.ts";
import type { Event } from "../../../app/state/types.ts";
import type { UserDateTimePreferences } from "../../../shared/utils/user-date-time.ts";
import { formatDuration } from "../list/duration.ts";
import {
  activityMessages,
  rateLimitStats,
  summaryIsParentMessage,
  summaryIsResponse,
  turnStats,
} from "./activity-utils.ts";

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

type ActivityContext = {
  events: Event[];
  attachments: ReadonlyMap<string, MessageAttachment[]> | undefined;
  running: boolean;
  runtimeMs: number | undefined;
};

/** Pass only the task state a row displays, so unrelated updates can skip it. */
export function activityGroupProps(
  { group, timestamp }: { group: ActivityGroup; timestamp: string },
  { events, attachments, running, runtimeMs }: ActivityContext,
) {
  const span = thinkingSpan(group, events);

  const completed = group.events.some(
    (event) => event.type === "task.completed",
  );

  return {
    group,
    timestamp,
    span,
    attachments: groupAttachments(group, attachments),
    thinking: running && span?.end === null,
    runtimeMs: completed ? runtimeMs : undefined,
  };
}

export type ActivityGroupProps = ReturnType<typeof activityGroupProps>;

type RowOptions = {
  span?: { start: number; end: number | null };
  /** The task's runtime, given only to the row that reports its completion. */
  runtimeMs?: number;
  preferences?: UserDateTimePreferences;
};

/** A finished thinking row states its duration in place of "Thinking…". */
function rowTitle(
  group: ActivityGroup,
  quietThinking: boolean,
  { span, runtimeMs }: RowOptions,
) {
  if (runtimeMs !== undefined) {
    return `Task completed after ${formatDuration(runtimeMs)}`;
  }

  if (
    span &&
    span.end !== null &&
    (group.kind !== "message" || quietThinking)
  ) {
    const thoughtMs = span.end - span.start;

    return thoughtMs >= 1000
      ? `Thought for ${formatDuration(thoughtMs)}`
      : "Thought";
  }

  return quietThinking ? "Thinking" : group.title;
}

function rowBadge(group: ActivityGroup, conversational: boolean) {
  if (group.state === "running") return "Working";
  if (group.state === "failed") return "Failed";

  return group.state === "completed" && !conversational && !group.childLifecycle
    ? "Done"
    : undefined;
}

/** What an Activity row says: its title, badge, text and headline numbers. */
export function activityRow(
  group: ActivityGroup,
  { span, runtimeMs, preferences }: RowOptions,
) {
  const conversational = group.kind === "message" || group.kind === "stream";

  // These results expand in place when their text exceeds the preview.
  const preview = group.events.find(
    (event) =>
      replyText(event) !== undefined ||
      compactionSummary(event) !== undefined ||
      !!eventPayload(event, "tool.completed")?.preview,
  );

  const { users, visible, hasResponse, onlyThinking } = activityMessages(
    group.events,
  );

  const quietThinking = conversational && onlyThinking;

  // Messages, replies and event/status rows with a summary show their text above;
  // tools and operations keep the structured debug body for their input and output.
  const showsOwnText =
    conversational ||
    users.length > 0 ||
    preview !== undefined ||
    ((group.kind === "event" || group.kind === "status") &&
      group.summary !== undefined);

  const parentMessage =
    group.summary !== undefined &&
    summaryIsParentMessage(group.events, group.summary);

  const responseSummary =
    group.summary !== undefined &&
    summaryIsResponse(group.events, group.summary);

  // The result's own preview and the user's messages already show this text.
  const summary =
    users.length === 0 &&
    group.summary !==
      (preview && eventPayload(preview, "tool.completed")?.content)
      ? group.summary
      : undefined;

  // A completed turn states its duration, tokens and cost without opening debug.
  const completion = group.events.find(
    (event) => event.type === "agent.completed",
  );

  const stats = completion
    ? [turnStats(completion).join(" · ")].filter(Boolean)
    : rateLimitStats(group.events, preferences);

  return {
    title: rowTitle(group, quietThinking, { span, runtimeMs }),
    badge: rowBadge(group, conversational),
    users,
    /** Worker content below the heading, which a lone thinking row leaves out. */
    content: conversational && !quietThinking ? visible : [],
    startedResponse: hasResponse && !quietThinking,
    preview,
    summary,
    parentMessage,
    responseSummary,
    stats,
    plan: eventPayload(group.events[0], "agent.plan"),
    quietThinking,
    showsOwnText,
  };
}
