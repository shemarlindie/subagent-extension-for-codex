import {
  READ_EVENTS,
  type ReadState,
} from "../../../src/core/shared/tasks/conversation/unread.ts";
import { previewEvents, previewTasks } from "./fixtures.ts";

/** Read tools the browser fixtures answer by changing what the user has read in memory. */
export const PREVIEW_UNREAD_TOOLS = [
  "app_set_task_read",
  "app_mark_task_unread_from",
  "app_mark_tasks_read",
];

// These start unread, so the list shows the dot and the Unread filter; the
// long conversation starts read through its middle, so Chat opens at a "New"
// divider partway down. The rest start read through their newest event.
const INITIALLY_UNREAD = new Set([
  "preview-audit",
  "preview-failed",
  "preview-question",
  "preview-input",
]);

const PARTLY_READ = "preview-long-chat";

const marks = new Map<string, ReadState>();

// Indexed once, so reading thousands of tasks stays quick.
const eventsByTask = Map.groupBy(previewEvents, (event) => event.task_id);
const taskEvents = (taskId: string) => eventsByTask.get(taskId) ?? [];

const newest = (taskId: string) => taskEvents(taskId).at(-1)?.id ?? 0;

function initiallyRead(taskId: string) {
  if (INITIALLY_UNREAD.has(taskId)) return 0;
  const events = taskEvents(taskId);

  return taskId === PARTLY_READ
    ? (events[Math.floor(events.length / 2)]?.id ?? 0)
    : newest(taskId);
}

function markFor(taskId: string) {
  const mark = marks.get(taskId) ?? {
    through: initiallyRead(taskId),
    unread: false,
  };

  marks.set(taskId, mark);

  return mark;
}

/** What the user has read of a fixture task, with the service's rules. */
export function previewReadState(taskId: string) {
  const mark = markFor(taskId);

  const latest =
    taskEvents(taskId).findLast((event) => READ_EVENTS.includes(event.type))
      ?.id ?? 0;

  return {
    unread: mark.unread || latest > mark.through,
    through: mark.through,
  };
}

function markRead(taskId: string, through = newest(taskId)) {
  const mark = markFor(taskId);
  mark.through = Math.max(mark.through, Math.min(through, newest(taskId)));
  mark.unread = false;
}

function known(taskId: unknown) {
  const task = previewTasks.find((task) => task.id === taskId);
  if (!task) throw new Error("Task not found");

  return task.id;
}

export function previewUnreadTool(name: string, args: Record<string, unknown>) {
  if (name === "app_mark_tasks_read") {
    const ids = (args.task_ids as unknown[]).map(known);
    for (const id of ids) markRead(id);

    return { task_ids: ids };
  }

  const id = known(args.task_id);

  if (name === "app_mark_task_unread_from") {
    const mark = markFor(id);
    mark.through = Math.min(Number(args.event_id) - 1, newest(id));
    mark.unread = false;

    return previewReadState(id);
  }

  const through = typeof args.through === "number" ? args.through : undefined;

  if (args.read) markRead(id, through);
  else markFor(id).unread = true;

  return previewReadState(id);
}
