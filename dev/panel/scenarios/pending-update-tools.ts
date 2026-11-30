import {
  isParentUpdateEvent,
  parentUpdate,
  type PendingTaskUpdates,
} from "../../../src/core/shared/tasks/conversation/parent-updates.ts";
import { previewArchivedAt } from "./archive-tools.ts";
import { previewEvents, previewTasks } from "./fixtures.ts";

// Codex hasn't seen these tasks' updates, so the header count starts with
// replies, a failure, a budget stop and a waiting question, and one task has
// several updates to select partly. Marking the question seen shows the normal
// state, and marking the rest hides the count.
const INITIALLY_PENDING = new Set([
  "preview-audit",
  "preview-failed",
  "preview-question",
  "preview-budget",
  "preview-conversation",
]);

const seen = new Set(
  previewEvents
    .filter((event) => !INITIALLY_PENDING.has(event.task_id))
    .map((event) => event.id),
);

/**
 * A view's pending updates from in-memory seen state, in the service's
 * grouping: tasks and updates newest first, archived left out.
 */
export function previewPendingUpdates(
  conversation: unknown,
): PendingTaskUpdates[] {
  const byTask = new Map<string, PendingTaskUpdates>();

  const updates = previewEvents
    .filter((event) => isParentUpdateEvent(event.type) && !seen.has(event.id))
    .sort((a, b) => b.id - a.id);

  for (const event of updates) {
    const task = previewTasks.find((item) => item.id === event.task_id);

    if (
      !task ||
      task.conversation_id !== conversation ||
      previewArchivedAt(task.id)
    ) {
      continue;
    }

    const update = parentUpdate(
      task,
      event,
      task.pending_input?.kind === "question",
    );

    if (!update) continue;

    const entry = byTask.get(task.id) ?? {
      task_id: task.id,
      title: task.title,
      updates: [],
    };

    entry.updates.push(update);
    byTask.set(task.id, entry);
  }

  return [...byTask.values()];
}

export function previewMarkSeen(args: Record<string, unknown>) {
  const ids = args.event_ids as number[];
  for (const id of ids) seen.add(id);

  return { event_ids: ids };
}
