import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { previewEvents, previewStreamingDrafts } from "./fixtures.ts";
import { liveConversationSnapshot } from "./live-conversation.ts";

const startedAt = Date.now();
// Indexed once, so reading thousands of tasks stays quick.
const eventsByTask = Map.groupBy(previewEvents, (event) => event.task_id);

/** One clock sample for all the live task, activity, chat and draft reads in a tool call. */
export function livePreview(elapsed = Date.now() - startedAt, epoch?: number) {
  const live = liveConversationSnapshot(elapsed, epoch);

  const taskFor = (task: Task): Task =>
    task.id === live.task.id
      ? {
          ...task,
          created_at: live.task.created_at,
          status: live.task.status,
          turn: live.task.turn,
          run_started_at: live.task.run_started_at,
          updated_at: live.task.updated_at,
        }
      : task;

  const eventsFor = (id: unknown) =>
    id === live.task.id ? live.events : (eventsByTask.get(id as string) ?? []);

  const draftFor = (id: unknown) => {
    if (id === live.task.id) return live.draft;

    const streaming = previewStreamingDrafts.find(
      (draft) => draft.taskId === id,
    );

    if (!streaming) return undefined;
    const { messageId, text, charactersPerSecond } = streaming;
    // A standalone streaming fixture grows at its rate, then pauses and restarts.
    const length = (elapsed / 1000) * charactersPerSecond;

    return {
      message_id: messageId,
      text: text.slice(
        0,
        Math.max(1, Math.round(length % (text.length + 300))),
      ),
    };
  };

  return { taskFor, eventsFor, draftFor, revision: live.revision };
}

/** Tasks and one clock sample of their reads. The showcase supplies its own. */
export type PreviewData = ReturnType<typeof livePreview> & { tasks: Task[] };
