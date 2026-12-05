import { eventPayload } from "../events/payload.ts";
import type { Event } from "../events/types.ts";
import { formatCount } from "../text.ts";

export function compactionCounts(before: number, after: number) {
  return `${formatCount(before)} → ${formatCount(after)} tokens`;
}

/** The same compaction note appears in Chat and Activity. */
export function compactionTitle(event: Event) {
  if (event.presentation?.kind === "compact_boundary") {
    return event.presentation.statusTitle ?? "Context compacted";
  }

  if (event.type !== "agent.compacted") return undefined;
  const counts = eventPayload(event, "agent.compacted")?.tokens;

  return counts
    ? `Context compacted · ${compactionCounts(counts.before, counts.after)}`
    : "Context compacted";
}
