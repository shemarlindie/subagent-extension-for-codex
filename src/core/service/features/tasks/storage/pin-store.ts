import { asc, eq, inArray } from "drizzle-orm";

import {
  reorderPins,
  type PinResult,
  type TaskPin,
} from "../../../../shared/tasks/pins.ts";
import { taskArchive, taskPins, tasks } from "./schema.ts";
import type { Store } from "./store.ts";

/**
 * Which tasks the user pinned to the top of the task list, and in what order.
 * Like archiving, pinning changes only what the panel lists.
 */
export class PinStore {
  constructor(private store: Store) {}

  private get orm() {
    return this.store.database.orm;
  }

  /**
   * Pins, moves or unpins an owner's tasks in one transaction, then numbers
   * the owner's pins from 0 again. Pinning skips archived tasks, which the
   * task list doesn't show.
   */
  setPins(owner: string, pins: TaskPin[]): PinResult {
    return this.store.transaction(() => {
      const result: PinResult = { task_ids: [], skipped: [] };
      const applied: TaskPin[] = [];

      for (const pin of pins) {
        const { id } = this.store.get(pin.task_id, owner);

        if (pin.pinned && this.archived(id)) {
          result.skipped.push(id);
        } else {
          applied.push(pin);
          result.task_ids.push(id);
        }
      }

      if (!applied.length) return result;

      const order = this.order(owner);
      const next = reorderPins(order, applied);
      const unpinned = order.filter((id) => !next.includes(id));

      if (unpinned.length) {
        this.orm
          .delete(taskPins)
          .where(inArray(taskPins.task_id, unpinned))
          .run();
      }

      // Only tasks whose place changed need a write.
      next.forEach((id, position) => {
        if (order[position] === id) return;

        this.orm
          .insert(taskPins)
          .values({ task_id: id, position })
          .onConflictDoUpdate({ target: taskPins.task_id, set: { position } })
          .run();
      });

      this.store.markChanged(owner);

      return result;
    });
  }

  /** The owner's pinned task IDs from first to last. */
  private order(owner: string) {
    return this.orm
      .select({ id: taskPins.task_id })
      .from(taskPins)
      .innerJoin(tasks, eq(tasks.id, taskPins.task_id))
      .where(eq(tasks.owner, owner))
      .orderBy(asc(taskPins.position))
      .all()
      .map((row) => row.id);
  }

  private archived(id: string) {
    return !!this.orm
      .select({ id: taskArchive.task_id })
      .from(taskArchive)
      .where(eq(taskArchive.task_id, id))
      .get();
  }
}
