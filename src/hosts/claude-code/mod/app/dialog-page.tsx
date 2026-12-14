import type { RenderChildren } from "claude-code";

import type {
  DialogState,
  SettingsPageDialog,
} from "../../../../panel/app/state/types.ts";
import { THREAD_TASK_NOTE } from "../../../../panel/features/delegation/delegation.ts";
import { delegateContent } from "../features/delegation/delegate-form.tsx";
import { PendingUpdatesForm } from "../features/dialogs/pending-updates-form.tsx";
import {
  ArchiveForm,
  DeleteForm,
  HandoffForm,
  WorktreeForm,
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
function dialogContent(dialog: ModalDialog):
  | {
      title: string;
      subtitle?: string;
      form: RenderChildren;
      footer?: RenderChildren;
    }
  | undefined {
  switch (dialog.kind) {
    case "handoff":
      return {
        title: dialog.target ? "Ask Claude Code" : "Bring to Claude Code",
        subtitle: handoffSubtitle(dialog),
        form: <HandoffForm dialog={dialog} />,
      };
    case "pending-updates":
      return {
        title: "Send pending worker updates",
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
    case "worktree":
      return {
        title:
          dialog.action === "remove"
            ? "Remove worktree?"
            : "Delete local branch?",
        form: <WorktreeForm dialog={dialog} />,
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
    case "delegate":
      return {
        title: "Advanced task",
        ...(view().state.conversation ? { subtitle: THREAD_TASK_NOTE } : {}),
        ...delegateContent(dialog),
      };
    // The pane uses its own request and preview pages.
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
      footer={content.footer}
      backLabel="Back"
      backDisabled={state.busy}
      onBack={() => controller.dismiss()}
    >
      {content.form}
    </Page>
  );
}
