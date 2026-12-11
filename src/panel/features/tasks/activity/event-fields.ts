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
export function eventFields({ type, data }: Event) {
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
