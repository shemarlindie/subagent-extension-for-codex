import type { Task } from "../../../../shared/tasks/model.ts";
import type { Store } from "../storage/store.ts";
import { measureTaskWrite, sendRef } from "./timing.ts";

/**
 * Rolls back the active turn's object as well as durable send acceptance.
 * `requestId` correlates the send's timing without being recorded.
 */
export function commitSend(
  store: Store,
  task: Task,
  write: () => void,
  requestId?: string,
) {
  // Sends mutate the collections below in place. Keep references to worker-owned state.
  const before = {
    ...task,
    queue: [...task.queue],
    pending_steers: [...task.pending_steers],
    budget: { ...task.budget },
  };

  measureTaskWrite({ task_id: task.id, send_ref: sendRef(requestId) }, () =>
    store.taskTransaction(task, write, before),
  );
}
