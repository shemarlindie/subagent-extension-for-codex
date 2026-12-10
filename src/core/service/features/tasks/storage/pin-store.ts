import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";

import {
  reorderPins,
  type PinResult,
  type TaskPin,
} from "../../../../shared/tasks/pins.ts";
import { tasks } from "./schema.ts";
import type { Store } from "./store.ts";

/**
 * Which tasks the user pinned to the top of the task list, and in what order,
 * as each task row's `pin_position`.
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

      const positions = new Map(
        this.orderedPins(owner).map(({ id, position }) => [id, position]),
      );

      const order = [...positions.keys()];
      const next = reorderPins(order, applied);
      const unpinned = order.filter((id) => !next.includes(id));

      if (unpinned.length) {
        this.orm
          .update(tasks)
          .set({ pin_position: null })
          .where(inArray(tasks.id, unpinned))
          .run();
      }

      next.forEach((id, position) => {
        if (positions.get(id) === position) return;

        this.orm
          .update(tasks)
          .set({ pin_position: position })
          .where(eq(tasks.id, id))
          .run();
      });

      this.store.markChanged(owner);

      return result;
    });
  }

  private orderedPins(owner: string) {
    return this.orm
      .select({ id: tasks.id, position: tasks.pin_position })
      .from(tasks)
      .where(and(eq(tasks.owner, owner), isNotNull(tasks.pin_position)))
      .orderBy(asc(tasks.pin_position))
      .all();
  }

  private archived(id: string) {
    return !!this.orm
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, id), isNotNull(tasks.archived_at)))
      .get();
  }
}
