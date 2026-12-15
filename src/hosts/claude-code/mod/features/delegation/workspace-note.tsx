import { readOnlyRole } from "../../../../../core/shared/tasks/model.ts";
import { workspaceNote } from "../../../../../panel/features/delegation/workspace-note.ts";
import { Help, Warning } from "../../ui/feedback.tsx";
import type { NewTaskDraft } from "./new-task-draft.ts";

/** Says how a task will edit a project with no commit, when it matters. */
export function WorkspaceNote({ draft }: { draft: NewTaskDraft }) {
  const note = workspaceNote({
    git: draft.git,
    savedStrategy: draft.defaults.task.workspace_strategy,
    readOnly: readOnlyRole(draft.worker.profile),
  });

  if (!note) return null;

  return note.warning ? (
    <Warning>{note.message}</Warning>
  ) : (
    <Help>{note.message}</Help>
  );
}
