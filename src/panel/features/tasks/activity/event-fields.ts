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

/** Fields whose text reads as prose. */
const PROSE = new Set([
  "text",
  "summary",
  "description",
  "suggestion",
  "result",
  "content",
]);

/** An event's prose, then its other fields, for events without their own view. */
export function eventFields({ type, data }: Event) {
  const entries = Object.entries(data).filter(
    ([key]) =>
      !ENVELOPE.has(key) &&
      !(type === "agent.completed" && key === "result") &&
      !(key === "total_cost_usd" && data.cost_usd !== undefined),
  );

  const isProse = ([key, value]: [string, unknown]) =>
    PROSE.has(key) && typeof value === "string";

  return {
    prose: entries.filter(isProse).map(([, value]) => value),
    fields: Object.fromEntries(entries.filter((entry) => !isProse(entry))),
  };
}
