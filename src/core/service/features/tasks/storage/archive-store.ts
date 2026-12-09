import { eq } from "drizzle-orm";

import {
  archivable,
  type ArchiveResult,
} from "../../../../shared/tasks/archive.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { taskArchive, taskPins } from "./schema.ts";
import type { Store } from "./store.ts";

/**
 * Which tasks the user archived, and when. Archiving changes only what the
 * panel lists, so it never touches the task's own state.
 */
export class ArchiveStore {
  constructor(private store: Store) {}

  private get orm() {
    return this.store.database.orm;
  }

  /**
   * Archives a task, keeping the time of an earlier archive. Archiving
   * unpins it, so unarchiving later lists it with the other tasks.
   */
  private archive(t: Task) {
    this.orm
      .insert(taskArchive)
      .values({ task_id: t.id, archived_at: now() })
      .onConflictDoNothing()
      .run();

    this.orm.delete(taskPins).where(eq(taskPins.task_id, t.id)).run();

    this.store.markChanged(t.owner);
  }

  /** Unarchives a task; one that isn't archived stays unchanged. */
  unarchive(t: Task) {
    const removed = this.orm
      .delete(taskArchive)
      .where(eq(taskArchive.task_id, t.id))
      .run();

    if (removed.changes) this.store.markChanged(t.owner);
  }

  /**
   * Archives or unarchives an owner's tasks in one transaction. Archiving
   * skips tasks that could still need the user (see `archivable`).
   */
  setArchived(owner: string, ids: string[], archived: boolean): ArchiveResult {
    return this.store.transaction(() => {
      const result: ArchiveResult = { task_ids: [], skipped: [] };

      for (const id of ids) {
        const t = this.store.get(id, owner);

        if (archived && !archivable(t)) {
          result.skipped.push(id);
          continue;
        }

        if (archived) this.archive(t);
        else this.unarchive(t);
        result.task_ids.push(id);
      }

      return result;
    });
  }
}
