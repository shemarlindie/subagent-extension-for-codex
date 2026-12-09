import { and, asc, eq, isNull, lte } from "drizzle-orm";

import {
  archivable,
  type ArchiveResult,
} from "../../../../shared/tasks/archive.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { taskArchive, tasks } from "./schema.ts";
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

  /** Archives a task, keeping the time of an earlier archive. */
  private archive(t: Task) {
    this.orm
      .insert(taskArchive)
      .values({ task_id: t.id, archived_at: now() })
      .onConflictDoNothing()
      .run();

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
   * Archives that cleanup hasn't run for and that started at or before
   * `before`, oldest first.
   */
  dueForCleanup(before: string) {
    return this.orm
      .select({
        task_id: taskArchive.task_id,
        archived_at: taskArchive.archived_at,
        owner: tasks.owner,
      })
      .from(taskArchive)
      .innerJoin(tasks, eq(tasks.id, taskArchive.task_id))
      .where(
        and(
          isNull(taskArchive.cleaned_at),
          lte(taskArchive.archived_at, before),
        ),
      )
      .orderBy(asc(taskArchive.archived_at))
      .all();
  }

  /** Whether the archive started at `archivedAt` still awaits cleanup. */
  awaitsCleanup(taskId: string, archivedAt: string) {
    return !!this.orm
      .select({ task_id: taskArchive.task_id })
      .from(taskArchive)
      .where(this.uncleaned(taskId, archivedAt))
      .get();
  }

  /** Records that cleanup ran for the archive started at `archivedAt`. */
  cleaned(taskId: string, archivedAt: string) {
    this.orm
      .update(taskArchive)
      .set({ cleaned_at: now() })
      .where(this.uncleaned(taskId, archivedAt))
      .run();
  }

  /** The task's archive row, if it started at `archivedAt` and isn't cleaned. */
  private uncleaned(taskId: string, archivedAt: string) {
    return and(
      eq(taskArchive.task_id, taskId),
      eq(taskArchive.archived_at, archivedAt),
      isNull(taskArchive.cleaned_at),
    );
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
