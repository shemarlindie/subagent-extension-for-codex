import { hash } from "node:crypto";

import { currentActivityStatus } from "../../../../shared/tasks/activity/activity-status.ts";
import type { PanelTask } from "../../../../shared/tasks/task-list.ts";
import {
  taskPreview,
  type PreviewTask,
} from "../../../../shared/tasks/task-previews.ts";
import type { Store } from "../storage/store.ts";
import { previewRows } from "../storage/task-list-rows.ts";

export type PreviewTarget = {
  conversation_id: string;
  known?: { revision: string; hash: string };
};

/** Return all unarchived previews when any preview changes. */
export function conversationPreviews(
  store: Store,
  owner: string,
  target: PreviewTarget,
  visible: PanelTask[] = [],
) {
  const rows = previewRows(store.database.orm, owner, target.conversation_id);
  // The pane already read recent activity for running tasks on its page.
  const page = new Map(visible.map((task) => [task.id, task]));

  const previews = rows.map((row) => {
    const task = page.get(row.id);
    if (task) return taskPreview(task);

    return taskPreview({
      ...row,
      reply:
        row.blocked === null ? undefined : { turn: row.blocked, blocked: true },
      live_activity:
        row.status === "running" && !row.pending_input
          ? currentActivityStatus(store.recentEvents(row.id, owner), {
              status: row.status,
            })
          : undefined,
    });
  });

  return changedPreviews(previews, target.known?.hash);
}

/** Hash the exact fields the client receives, in display order. */
export function changedPreviews(tasks: PreviewTask[], known?: string) {
  const digest = hash("sha256", JSON.stringify(tasks), "base64url");

  return digest === known ? undefined : { hash: digest, tasks };
}
