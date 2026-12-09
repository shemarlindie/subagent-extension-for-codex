import { eq } from "drizzle-orm";

import type { PinResult, TaskPin } from "../../../../shared/tasks/pins.ts";
import { taskArchive, taskPins } from "./schema.ts";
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
   * Pins, moves or unpins an owner's tasks in one transaction. Pinning skips
   * archived tasks, which the task list doesn't show.
   */
  setPins(owner: string, pins: TaskPin[]): PinResult {
    return this.store.transaction(() => {
      const result: PinResult = { task_ids: [], skipped: [] };

      for (const { task_id, position } of pins) {
        const t = this.store.get(task_id, owner);

        if (position === null) {
          this.orm.delete(taskPins).where(eq(taskPins.task_id, t.id)).run();
        } else if (this.archived(t.id)) {
          result.skipped.push(t.id);
          continue;
        } else {
          this.orm
            .insert(taskPins)
            .values({ task_id: t.id, position })
            .onConflictDoUpdate({ target: taskPins.task_id, set: { position } })
            .run();
        }

        result.task_ids.push(t.id);
      }

      if (result.task_ids.length) this.store.markChanged(owner);

      return result;
    });
  }

  private archived(id: string) {
    return !!this.orm
      .select({ id: taskArchive.task_id })
      .from(taskArchive)
      .where(eq(taskArchive.task_id, id))
      .get();
  }
}
