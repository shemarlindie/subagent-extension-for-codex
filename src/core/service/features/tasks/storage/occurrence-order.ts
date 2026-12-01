import { and, desc, eq, gt, lte, sql, type SQL } from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import type { Database } from "../../../platform/database/database.ts";
import { EVENT_PAGE_SIZE, eventColumns } from "./event-records.ts";
import { events } from "./schema.ts";
import { decodeEvent } from "./stored.ts";

/** Native time with receipt time as a fallback. Must match the events_task_occurred index. */
const occurrence = sql<string>`coalesce(${events.occurred_at}, ${events.timestamp})`;

/** Position in the chronological window. The delivery ID breaks ties. */
export type OccurrenceKey = { at: string; id: number };

export const occurrenceKey = (event: Event): OccurrenceKey => ({
  at: event.occurred_at ?? event.timestamp,
  id: event.id,
});

/** Builds an indexed range against an occurrence key, including its tie breaker. */
export function comparedTo(operator: "<" | ">" | ">=", key: OccurrenceKey) {
  const time = sql.raw(operator === "<" ? "<" : ">");

  return sql`(${occurrence} ${time}= ${key.at} and (${occurrence} ${time} ${key.at} or ${events.id} ${sql.raw(operator)} ${key.id}))`;
}

/** Returns the oldest key in a full window, or undefined while the window is growing. */
export function occurrenceWindowStart(
  database: Database,
  id: string,
  depth: number,
  range?: { after: number; through: number },
): OccurrenceKey | undefined {
  return database.orm
    .select({ at: occurrence, id: events.id })
    .from(events)
    .where(
      and(
        eq(events.task_id, id),
        range && gt(events.id, range.after),
        range && lte(events.id, range.through),
      ),
    )
    .orderBy(desc(occurrence), desc(events.id))
    .limit(1)
    .offset(depth - 1)
    .get();
}

/** Reads one page in the requested order. The caller must verify task ownership. */
export function matchingEvents(
  database: Database,
  id: string,
  filter: SQL | undefined,
  order: "occurrence" | "id",
): Event[] {
  return database.orm
    .select(eventColumns)
    .from(events)
    .where(and(eq(events.task_id, id), filter))
    .orderBy(...(order === "id" ? [events.id] : [occurrence, events.id]))
    .limit(EVENT_PAGE_SIZE)
    .all()
    .map(decodeEvent);
}
