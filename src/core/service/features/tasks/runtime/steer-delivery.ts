import { randomUUID } from "node:crypto";

import type { Task } from "../../../../shared/tasks/model.ts";
import type { Store } from "../storage/store.ts";

export function uncertainSteer(t: Task) {
  return t.queue.find((m) => m.submission === "uncertain");
}

/** Only one native submission can cross the queue's head until receipt is proven. */
export function submittingSteer(store: Store, t: Task, id: string) {
  const message = t.pending_steers[0];
  if (!message || message.id !== id || message.submission) return false;
  message.submission = "attempted";
  store.save(t);

  return true;
}

export function rejectedSteer(store: Store, t: Task, id: string) {
  const message = t.pending_steers.find((m) => m.id === id);

  if (message?.submission === "attempted") {
    message.submission = "absent";
    store.save(t);
  }
}

/** The app-only endpoint supplies user authority. A repeated decision is a no-op. */
export function decideDelivery(
  store: Store,
  t: Task,
  id: string,
  resend: boolean,
) {
  if (t.steer_decisions?.[id]) return false;
  const held = uncertainSteer(t);

  if (!held || held.id !== id) {
    throw new Error("This message is no longer awaiting a delivery decision.");
  }

  const submissionId = resend ? randomUUID() : undefined;

  t.steer_decisions = {
    ...t.steer_decisions,
    [id]: { resend, submission_id: submissionId },
  };

  if (resend) {
    delete held.submission;
  } else {
    store.event(t, "task.message_removed", { message_id: id });
    t.queue = t.queue.filter((message) => message.id !== id);
  }

  return true;
}
