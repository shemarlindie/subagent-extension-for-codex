import { memo } from "react";

import { Notice } from "../../../shared/components/notice/notice.tsx";
import type { workspaceNote } from "../workspace-note.ts";

type WorkspaceNoteViewProps = {
  note: ReturnType<typeof workspaceNote>;
};

/** Says how a task will edit a project with no commit, when it matters. */
export const WorkspaceNoteView = memo(function WorkspaceNoteView({
  note,
}: WorkspaceNoteViewProps) {
  if (!note) return null;

  return (
    <Notice
      tone={note.warning ? "warning" : "plain"}
      className="workspace-note"
    >
      <p>{note.message}</p>
    </Notice>
  );
});
