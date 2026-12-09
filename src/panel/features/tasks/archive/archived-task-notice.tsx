import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Notice } from "../../../shared/components/notice/notice.tsx";
import { formatArchivedAt } from "./archived-at.ts";

/** Says when the open task was archived, with a button to unarchive it. Renders nothing for other tasks. */
export function ArchivedTaskNotice({ task }: { task: Task }) {
  const controller = useController();
  const host = useSnapshot((state) => state.host);
  const archivedAt = task.archived_at;

  if (!archivedAt) return null;

  return (
    <Notice tone="info" className="archived-task-notice">
      <p>This task is archived.</p>
      <p className="archived-task-notice-date">
        <time dateTime={archivedAt}>{formatArchivedAt(archivedAt, host)}</time>
      </p>
      <Button
        onClick={() =>
          controller.run(() => controller.taskActions.archive.toggle(task))
        }
      >
        Unarchive
      </Button>
    </Notice>
  );
}
