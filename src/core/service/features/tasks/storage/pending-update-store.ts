import {
  and,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  type SQL,
} from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import type { Database } from "../../../platform/database/database.ts";
import { eventColumns } from "./event-records.ts";
import { events, pendingUpdates, taskKey, tasks } from "./schema.ts";
import type { Store } from "./store.ts";
import { decodeEvent } from "./stored.ts";

/**
 * Clears a task's requests other than its current one. `Store.save` calls it,
 * and `insertEvent` adds the rows.
 */
export function clearEndedRequests(orm: Database["orm"], t: Task) {
  const current = t.pending_input?.id;

  orm
    .delete(pendingUpdates)
    .where(
      and(
        eq(pendingUpdates.task_key, taskKey(t.id)),
        isNotNull(pendingUpdates.request_id),
        current === undefined
          ? undefined
          : ne(pendingUpdates.request_id, current),
      ),
    )
    .run();
}

/**
 * Worker updates the parent agent still has to pick up. A message read clears
 * the updates it returns, and the user can clear them from the panel.
 */
export class PendingUpdateStore {
  constructor(private store: Store) {}

  private get orm() {
    return this.store.database.orm;
  }

  /** Clears a task's updates after event `after` through `through`. */
  clearRange(owner: string, id: string, after: number, through: number) {
    this.delete(
      owner,
      and(
        eq(pendingUpdates.task_key, taskKey(id)),
        gt(pendingUpdates.event_id, after),
        lte(pendingUpdates.event_id, through),
      ),
    );
  }

  /** Clears an owner's updates with these event ids. */
  clear(owner: string, ids: number[]) {
    if (ids.length) this.delete(owner, inArray(pendingUpdates.event_id, ids));
  }

  private delete(owner: string, where: SQL | undefined) {
    const owned = this.orm
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(eq(tasks.key, pendingUpdates.task_key), eq(tasks.owner, owner)),
      );

    const cleared = this.orm
      .delete(pendingUpdates)
      .where(and(where, exists(owned)))
      .run();

    if (cleared.changes) this.store.markChanged(owner);
  }

  /**
   * Pending update events, oldest first, from an owner's tasks in a
   * conversation. Archived tasks are left out.
   */
  pending(owner: string, conversation: string): Event[] {
    return this.orm
      .select({ taskId: tasks.id, event: eventColumns })
      .from(pendingUpdates)
      .innerJoin(tasks, eq(tasks.key, pendingUpdates.task_key))
      .innerJoin(events, eq(events.id, pendingUpdates.event_id))
      .where(
        and(
          eq(tasks.owner, owner),
          eq(tasks.conversation_id, conversation),
          isNull(tasks.archived_at),
        ),
      )
      .orderBy(pendingUpdates.event_id)
      .all()
      .map(({ taskId, event }) => decodeEvent(event, taskId));
  }
}
