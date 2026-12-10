import { and, eq, type SQL } from "drizzle-orm";

import { decodedEvent } from "../../../../shared/events/decode.ts";
import { eventPayload } from "../../../../shared/events/payload.ts";
import { isChatEvent } from "../../../../shared/tasks/conversation/chat.ts";
import { isParentUpdateEvent } from "../../../../shared/tasks/conversation/parent-updates.ts";
import { now } from "../../../../shared/time.ts";
import type { Database } from "../../../platform/database/database.ts";
import type { EventStorageMetrics } from "./event-storage-metrics.ts";
import { events, pendingUpdates, taskKey } from "./schema.ts";
import { decodeEvent } from "./stored.ts";

export const EVENT_PAGE_SIZE = 1000;

export const eventColumns = {
  id: events.id,
  type: events.type,
  timestamp: events.timestamp,
  occurred_at: events.occurred_at,
  data: events.data,
};

/** Read events for a single task. The caller verifies task ownership. */
export function readEvents(
  orm: Database["orm"],
  taskId: string,
  filter?: SQL,
  limit?: number,
  order: (SQL | typeof events.id)[] = [events.id],
) {
  const query = orm
    .select(eventColumns)
    .from(events)
    .where(and(eq(events.task_key, taskKey(taskId)), filter))
    .orderBy(...order);

  return (limit === undefined ? query : query.limit(limit))
    .all()
    .map((row) => decodeEvent(row, taskId));
}

/** Internal lookup. The caller must authorize the task before reading. */
export function readOriginalResponse(
  database: Database,
  id: string,
  responseRef: string,
): unknown {
  const row = database.orm
    .select({ body: events.original_response })
    .from(events)
    .where(
      and(
        eq(events.response_ref, responseRef),
        eq(events.task_key, taskKey(id)),
      ),
    )
    .get();

  return row?.body ? JSON.parse(row.body) : undefined;
}

/**
 * Serialize the original once and keep it outside ordinary event projections.
 * Only an owning event with a `response_ref` stores one.
 */
function splitOriginalResponse(payload: Record<string, unknown>) {
  const response =
    typeof payload.response_ref === "string" &&
    payload.raw_response !== undefined
      ? {
          id: payload.response_ref,
          body: JSON.stringify(payload.raw_response),
        }
      : undefined;

  const { raw_response: _original, ...data } = payload;

  return { data, response, serialized: JSON.stringify(data) };
}

export function insertEvent(
  database: Database,
  metrics: EventStorageMetrics,
  taskId: string,
  type: string,
  payload: Record<string, unknown>,
  occurredAt?: string,
) {
  const timestamp = now();
  const stored = splitOriginalResponse(payload);

  const { id } = database.orm
    .insert(events)
    .values({
      task_key: taskKey(taskId),
      type,
      timestamp,
      occurred_at: occurredAt,
      data: stored.serialized,
      response_ref: stored.response?.id,
      original_response: stored.response?.body,
      chat: isChatEvent(type, stored.data),
    })
    .returning({ id: events.id })
    .get();

  metrics.committed(database, taskId, stored.serialized, stored.response?.body);

  const event = decodedEvent({
    id,
    task_id: taskId,
    type,
    timestamp,
    occurred_at: occurredAt ?? null,
    data: stored.data,
  });

  if (isParentUpdateEvent(type)) {
    database.orm
      .insert(pendingUpdates)
      .values({
        event_id: id,
        task_key: taskKey(taskId),
        request_id: eventPayload(event, "agent.input_required")?.request?.id,
      })
      .run();
  }

  return event;
}
