import { and, desc, eq, gt, lte, sql, type SQL } from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import type { Database } from "../../../platform/database/database.ts";
import { EVENT_PAGE_SIZE, eventColumns } from "./event-records.ts";
import { events } from "./schema.ts";
import { decodeEvent } from "./stored.ts";

/**
 * When an event happened: the provider's time, or when the service received
 * it. The `events_task_occurred` index holds the same expression, with the
 * id breaking ties.
 */
const occurrence = sql<string>`coalesce(${events.occurred_at}, ${events.timestamp})`;

/** An event's place in occurrence order. */
export type OccurrenceKey = { at: string; id: number };

export const occurrenceKey = (event: Event): OccurrenceKey => ({
  at: event.occurred_at ?? event.timestamp,
  id: event.id,
});

/**
 * Compares events to `key` in occurrence order. Written as a range on the
 * time with the id deciding ties, so SQLite can seek the index to it.
 */
export function comparedTo(operator: "<" | ">" | ">=", key: OccurrenceKey) {
  const time = sql.raw(operator === "<" ? "<" : ">");

  return sql`(${occurrence} ${time}= ${key.at} and (${occurrence} ${time} ${key.at} or ${events.id} ${sql.raw(operator)} ${key.id}))`;
}

/**
 * The key of the `depth`th latest to occur of a task's events, or of those
 * after `after` and through `through` when given, so the events from it on
 * are the latest `depth`; undefined when there are fewer than that.
 */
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

/**
 * A page of a task's events matching `filter`, in occurrence order or by id.
 * Internal: callers check the task's owner first.
 */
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
