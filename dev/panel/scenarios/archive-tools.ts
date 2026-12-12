import { archivable } from "../../../src/core/shared/tasks/archive.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";

/** Archive tools the browser fixtures answer by archiving tasks in memory. */
export const PREVIEW_ARCHIVE_TOOLS = ["app_set_tasks_archived"];

// Cover both Other archived tasks and a registered checkout's archive.
const archived = new Map([
  ["preview-legacy-archived", "2026-12-05T15:39:00.000Z"],
  ["preview-mobile-archived", "2026-12-05T15:40:00.000Z"],
  ["preview-docs-archived", "2026-12-05T15:42:00.000Z"],
]);

/** When a fixture task was archived, until the preview reloads. */
export const previewArchivedAt = (taskId: string) => archived.get(taskId);

/**
 * Archives or unarchives fixture tasks with the service's rules. With `stop`,
 * it archives tasks with pending work as if they had stopped.
 */
export function previewArchiveTool(
  tasks: Task[],
  args: Record<string, unknown>,
) {
  const listed = (args.task_ids as unknown[]).map((id) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) throw new Error("Task not found");

    return task;
  });

  const archiving = !!args.archived;

  const skipped =
    archiving && !args.stop ? listed.filter((task) => !archivable(task)) : [];

  const changed = listed.filter((task) => !skipped.includes(task));
  const at = new Date().toISOString();

  for (const task of changed) {
    if (!archiving) {
      archived.delete(task.id);
    } else if (!archived.has(task.id)) {
      archived.set(task.id, at);
    }
  }

  return {
    task_ids: changed.map((task) => task.id),
    skipped: skipped.map((task) => task.id),
  };
}
