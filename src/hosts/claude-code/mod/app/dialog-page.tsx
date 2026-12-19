import type {
  DialogState,
  SettingsPageDialog,
} from "../../../../panel/app/state/types.ts";
import { PendingUpdatesForm } from "../features/dialogs/pending-updates-form.tsx";
import {
  ArchiveForm,
  DeleteForm,
  HandoffForm,
} from "../features/dialogs/task-dialogs.tsx";
import { ProjectForm } from "../features/projects/project-forms.tsx";
import { RemoveProjectForm } from "../features/projects/remove-project-form.tsx";
import { Page } from "../layout/page.tsx";
import { view } from "../ui/view.ts";

type ModalDialog = Exclude<DialogState, SettingsPageDialog>;

function handoffSubtitle(dialog: Extract<ModalDialog, { kind: "handoff" }>) {
  if (dialog.target?.kind !== "changes") return dialog.task.title;

  return dialog.target.scope === "turn"
    ? "Changes · This turn"
    : "Changes · Whole task";
}

/** A dialog's title and form. */
function dialogContent(dialog: ModalDialog) {
  switch (dialog.kind) {
    case "handoff":
      return {
        title: dialog.target ? "Ask Claude Code" : "Bring to Claude Code",
        subtitle: handoffSubtitle(dialog),
        form: <HandoffForm dialog={dialog} />,
      };
    case "pending-updates":
      return {
        title: "Pending worker updates",
        form: <PendingUpdatesForm />,
      };
    case "delete":
      return { title: "Delete task?", form: <DeleteForm dialog={dialog} /> };
    case "archive":
      return {
        title:
          dialog.tasks.length === 1
            ? "Stop and archive task?"
            : `Stop and archive ${dialog.tasks.length} tasks?`,
        form: <ArchiveForm dialog={dialog} />,
      };
    case "project":
      return { title: "Add project", form: <ProjectForm dialog={dialog} /> };
    case "remove-missing":
    case "remove-project":
      return {
        title:
          dialog.kind === "remove-missing"
            ? "Remove missing projects?"
            : "Remove project?",
        form: <RemoveProjectForm dialog={dialog} />,
      };
    case "worktree":
    case "delegate":
    case "file":
    case "respond":
    case "attachment":
    case "draft-attachment":
      return undefined;
  }
}

/** The open dialog, as a page. */
export function DialogPage({ dialog }: { dialog: ModalDialog }) {
  const { controller, state } = view();
  const content = dialogContent(dialog);
  if (!content) return null;

  return (
    <Page
      title={content.title}
      subtitle={content.subtitle}
      backLabel="Back"
      backDisabled={state.busy}
      onBack={() => controller.dismiss()}
    >
      {content.form}
    </Page>
  );
}
