import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import { activityPresentation } from "../../../../core/shared/providers/activity/presentation.ts";
import type {
  ActivityContent,
  ActivityContentBlock,
  ActivityRateLimitWindow,
} from "../../../../core/shared/providers/activity/types.ts";
import type { ActivityGroup } from "../../../../core/shared/tasks/activity/activity-events.ts";
import { compactionTitle } from "../../../../core/shared/tasks/compaction.ts";
import { fieldLabel, formatCount } from "../../../../core/shared/text.ts";
import type { Event } from "../../../app/state/types.ts";
import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../../shared/utils/user-date-time.ts";
import { formatDuration } from "../list/duration.ts";

export const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const isText = (
  block: ActivityContent,
): block is string | { type: "text"; text: string } =>
  typeof block === "string" || block.type === "text";

function literalMessage(
  message: EventPayloadMap["agent.content"],
  blocks: ActivityContent[],
) {
  if (message.text !== undefined) return message.text;

  if (blocks.every(isText)) {
    return blocks
      .map((block) => (typeof block === "string" ? block : block.text))
      .join("\n");
  }

  return undefined;
}

/** Read each message once, including the typed content behind a literal user bubble. */
function activityMessage(event: Event) {
  const message =
    eventPayload(event, "agent.message") ??
    eventPayload(event, "agent.content");

  const content = message?.content ?? message?.text ?? [];
  const blocks = Array.isArray(content) ? content : [content];

  const text =
    message?.role === "user" ? literalMessage(message, blocks) : undefined;

  const thinking =
    blocks.length > 0 &&
    blocks.every(
      (block) => typeof block !== "string" && block.type === "thinking",
    );

  return { blocks, text, thinking, user: message?.role === "user" };
}

/** Build the user bubbles and worker content displayed by one Activity group. */
export function activityMessages(events: ActivityGroup["events"]) {
  const users: { id: number; text: string }[] = [];

  const visible: {
    id: number;
    content: ActivityContent[];
    markdown: boolean;
  }[] = [];

  const hasResponse = events.some(
    ({ view }) =>
      view.kind === "known" &&
      view.type === "agent.message" &&
      view.data.phase === undefined,
  );

  let hasMessage = false;
  let onlyThinking = true;

  for (const event of events) {
    const { id, type } = event;

    if (type !== "agent.message" && type !== "agent.content") {
      const instruction = eventPayload(event, "task.instruction");

      if (instruction?.from === "user") {
        users.push({ id, text: instruction.message });
      }

      continue;
    }

    hasMessage = true;

    const { blocks, text, thinking, user } = activityMessage(event);
    onlyThinking &&= thinking;

    if (text !== undefined) {
      users.push({ id, text });
      continue;
    }

    // A response envelope already shows the worker's prose in its summary.
    const hideText = hasResponse && !user;

    const content = hideText
      ? blocks.filter((block) => !isText(block))
      : blocks;

    if (content.length) {
      visible.push({
        id,
        content,
        markdown: !hasResponse && !user,
      });
    }
  }

  if (!hasMessage) {
    const content = streamContent(events);

    if (content.length) {
      visible.push({ id: events[0].id, content, markdown: true });
    }
  }

  return {
    users,
    visible,
    hasResponse,
    onlyThinking: hasMessage && onlyThinking,
  };
}

export function formatActivityTime(
  timestamp: string,
  preferences: UserDateTimePreferences = {},
) {
  const options: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
  };

  try {
    return new Date(timestamp).toLocaleTimeString(preferences.locale, {
      ...options,
      timeZone: preferences.timeZone,
    });
  } catch {
    return new Date(timestamp).toLocaleTimeString(undefined, options);
  }
}

/** Match tool results to their names within this activity group. */
export function eventToolNames(events: Event[]) {
  const tools = new Map<string, string>();

  for (const event of events) {
    const tool = eventPayload(event, "tool.started");
    if (tool?.id) tools.set(tool.id, tool.name ?? "Tool");
  }

  return tools;
}

export function eventTitle(
  event: Event,
  failed: boolean,
  tools: ReadonlyMap<string, string>,
) {
  const presentation = activityPresentation(event);
  if (presentation.title) return presentation.title;
  if (eventPayload(event, "agent.message")) return "Worker message";

  const content = eventPayload(event, "agent.content");

  if (content) {
    return content.role === "user" ? "User content" : "Agent content";
  }

  const started = eventPayload(event, "tool.started");

  if (started) {
    return `${started.name ?? "Tool"} started`;
  }

  const completed = eventPayload(event, "tool.completed");

  if (completed) {
    const toolName = completed.id ? tools.get(completed.id) : undefined;

    return `${toolName ?? "Tool"} ${failed ? "failed" : "completed"}`;
  }

  if (eventPayload(event, "agent.started")) return "Agent started";

  if (eventPayload(event, "agent.completed")) {
    return `Agent ${failed ? "failed" : "finished"}`;
  }

  return compactionTitle(event) ?? fieldLabel(event.type);
}

/** Rebuilds visible content blocks from provider-normalized stream updates. */
function streamContent(events: Event[]) {
  const blocks = new Map<number, ActivityContentBlock>();

  for (const event of events) {
    const update = activityPresentation(event).stream?.update;
    if (!update) continue;
    const { index, block: initial, append } = update;
    if (!Number.isSafeInteger(index) || index < 0) continue;
    if (initial) blocks.set(index, { ...initial });

    if (append) {
      switch (append.field) {
        case "text": {
          const previous = blocks.get(index);
          const text = previous?.type === "text" ? previous.text : "";
          blocks.set(index, { type: "text", text: text + append.text });
          break;
        }

        case "thinking": {
          const previous = blocks.get(index);

          const thinking =
            previous?.type === "thinking" ? previous.thinking : "";

          blocks.set(index, {
            type: "thinking",
            thinking: thinking + append.text,
          });

          break;
        }

        case "partial_json": {
          const previous = blocks.get(index);

          const partialJson =
            previous?.type === "input_json_delta" ? previous.partial_json : "";

          blocks.set(index, {
            type: "input_json_delta",
            partial_json: partialJson + append.text,
          });

          break;
        }
      }
    }
  }

  return [...blocks.values()];
}

/**
 * Whether a row's summary is the worker's Markdown response: a reply, or the
 * SDK result that repeats it. Other summaries are plain status text.
 */
export function summaryIsResponse(events: Event[], summary: string) {
  return events.some(
    (event) =>
      eventPayload(event, "agent.completed")?.result === summary ||
      (event.presentation?.summaryIsResponse === true &&
        event.presentation.summary === summary),
  );
}

/** The parent agent writes Markdown briefs, rendered as in its Chat bubble. */
export function summaryIsParentMessage(events: Event[], summary: string) {
  return events.some((event) => {
    const instruction = eventPayload(event, "task.instruction");

    return instruction?.from === "parent" && instruction.message === summary;
  });
}

/** How much of a result its row shows before **More**, in characters. */
export const RESPONSE_PREVIEW_LENGTH = 100;

/** Shorten a result for its row, keeping the final lines for command output. */
export function responsePreview(text: string, fromEnd = false) {
  const chars = Array.from(text);

  if (chars.length <= RESPONSE_PREVIEW_LENGTH) return text;

  return fromEnd
    ? `...${chars.slice(-RESPONSE_PREVIEW_LENGTH).join("").trimStart()}`
    : `${chars.slice(0, RESPONSE_PREVIEW_LENGTH).join("").trimEnd()}...`;
}

const tokenCount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/** Headline numbers of a completed turn, readable without opening its debug view. */
export function turnStats(event: Event) {
  const data = eventPayload(event, "agent.completed");
  const usage = data?.usage;
  const stats: string[] = [];

  if (
    typeof data?.duration_ms === "number" &&
    Number.isFinite(data.duration_ms)
  ) {
    stats.push(formatDuration(data.duration_ms));
  }

  const input =
    tokenCount(usage?.input_tokens) +
    tokenCount(usage?.cache_creation_input_tokens) +
    tokenCount(usage?.cache_read_input_tokens);

  const output = tokenCount(usage?.output_tokens);

  if (input || output) {
    stats.push(`${formatCount(input)} in · ${formatCount(output)} out tokens`);
  }

  // Providers report the session's cumulative cost, not this turn's.
  if (typeof data?.cost_usd === "number" && Number.isFinite(data.cost_usd)) {
    stats.push(
      `${new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 4,
      }).format(data.cost_usd)} session cost`,
    );
  }

  return stats;
}

/** Latest normalized utilization for each rate-limit window in a status group. */
export function rateLimitStats(
  events: Event[],
  preferences?: UserDateTimePreferences,
) {
  const windows = new Map<string, ActivityRateLimitWindow>();

  for (const event of events) {
    for (const window of activityPresentation(event).rateLimitWindows ?? []) {
      windows.set(window.id, window);
    }
  }

  // Sorting by id lists Claude's 5-hour window before its 7-day windows.
  const sorted = [...windows.values()].sort((a, b) => a.id.localeCompare(b.id));

  return sorted.map((window) => {
    const stats = [
      window.label,
      `${(window.utilization * 100).toLocaleString()}% used`,
    ];

    if (window.resetsAt !== undefined) {
      stats.push(
        `Resets ${formatUserDateTime(new Date(window.resetsAt * 1000).toISOString(), preferences, { timeZoneName: undefined, second: undefined })}`,
      );
    }

    return stats.join(" · ");
  });
}
