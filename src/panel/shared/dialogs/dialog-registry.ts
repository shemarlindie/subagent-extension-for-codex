import type { DialogState } from "../../app/state/types.ts";
import {
  attachmentDialog,
  draftAttachmentDialog,
} from "../../features/attachments/attachment-dialog.tsx";
import { changedFileDialog } from "../../features/changes/changed-file-preview.tsx";
import { worktreeDialog } from "../../features/changes/worktree-form.tsx";
import {
  delegateDialog,
  delegateLoadingDialog,
} from "../../features/delegation/delegate-form.tsx";
import { projectDialog } from "../../features/projects/project-form.tsx";
import { removeProjectDialog } from "../../features/projects/remove-project-form.tsx";
import {
  settingsDialog,
  settingsLoadingDialog,
} from "../../features/settings/settings-form.tsx";
import { deleteTaskDialog } from "../../features/tasks/controls/delete-task-form.tsx";
import { handoffDialog } from "../../features/tasks/controls/handoff-form.tsx";
import { permissionDialog } from "../../features/tasks/controls/permission-form.tsx";
import { pendingUpdatesDialog } from "../../features/tasks/pending-updates/pending-updates-form.tsx";
import type { DialogDefinition, DialogKind } from "./dialog-definition.ts";

// A new dialog variant fails to compile until it is registered here.
const registry: { [K in DialogKind]: DialogDefinition<K> } = {
  "remove-project": removeProjectDialog,
  project: projectDialog,
  settings: settingsDialog,
  "settings-loading": settingsLoadingDialog,
  delegate: delegateDialog,
  "delegate-loading": delegateLoadingDialog,
  respond: permissionDialog,
  handoff: handoffDialog,
  "pending-updates": pendingUpdatesDialog,
  delete: deleteTaskDialog,
  file: changedFileDialog,
  attachment: attachmentDialog,
  "draft-attachment": draftAttachmentDialog,
  worktree: worktreeDialog,
};

/** Looks up by the dialog's kind, which TypeScript cannot correlate with the entry. */
export function dialogDefinition(dialog: DialogState) {
  return registry[dialog.kind] as unknown as DialogDefinition<DialogKind>;
}
