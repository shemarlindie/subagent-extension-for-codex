import { memo } from "react";

import type { Task } from "../../../../app/state/types.ts";
import { Button } from "../../../../shared/components/button/button.tsx";
import { Notice } from "../../../../shared/components/notice/notice.tsx";
import { workspaceFallbackReason } from "../../task-workspace.ts";
import { useDismissedNotices } from "./dismissed-notices.ts";

type WorkspaceFallbackNoticeProps = { task: Task };

/** Warns that a task lost the worktree its user's default asked for. */
export const WorkspaceFallbackNotice = memo(function WorkspaceFallbackNotice({
  task,
}: WorkspaceFallbackNoticeProps) {
  const [dismissed, dismiss] = useDismissedNotices();
  const reason = workspaceFallbackReason(task);

  if (!reason || dismissed.has(task.id)) return null;

  return (
    <Notice
      tone="warning"
      message={reason}
      inlineAction={
        <Button variant="text" onClick={() => dismiss(task.id)}>
          Dismiss
        </Button>
      }
    />
  );
});
