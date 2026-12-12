import {
  useLayoutEffect,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import type {
  RemoveMissingDialog,
  RemoveProjectDialog,
} from "../../app/state/types.ts";
import { Checkbox } from "../../shared/components/checkbox/checkbox.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { DeletionOption } from "../tasks/controls/deletion-option.tsx";
import {
  RemovalReview,
  REVIEW_PAGE_SIZE,
} from "../tasks/controls/removal-review.tsx";
import { TaskDeletionDetails } from "../tasks/controls/task-deletion-details.tsx";
import { useTaskDeletionPreview } from "../tasks/controls/use-task-deletion-preview.ts";
import { removeMissingProjects } from "./project-mutation.ts";

type ProjectRemovalFormProps = {
  dialog: RemoveProjectDialog | RemoveMissingDialog;
  children: ReactNode;
};

function removalSelection(dialog: ProjectRemovalFormProps["dialog"]) {
  if (dialog.kind === "remove-missing") return { missing: dialog.repositories };
  const { repository, missing } = dialog.project;

  return missing ? { missing: [repository] } : { repository };
}

function removalLabel(
  dialog: ProjectRemovalFormProps["dialog"],
  tasks: number,
) {
  const folders =
    dialog.kind === "remove-missing" ? dialog.repositories.length : 1;

  const label =
    folders > 1
      ? `Remove ${folders.toLocaleString()} projects`
      : "Remove project";

  if (!tasks) return label;

  return `${label} and ${tasks.toLocaleString()} ${tasks === 1 ? "task" : "tasks"}`;
}

/** Both removal flows start with approvals only. The preview binds the optional deletion to exact folders. */
export function ProjectRemovalForm({
  dialog,
  children,
}: ProjectRemovalFormProps) {
  const controller = useController();
  const { busy, scopeVersion } = useSnapshot(["busy", "scopeVersion"]);
  const [removeTasks, setRemoveTasks] = useState(false);
  const [deleteAgentTasks, setDeleteAgentTasks] = useState(false);
  const selection = removalSelection(dialog);

  const deletion = useTaskDeletionPreview(
    selection,
    deleteAgentTasks,
    removeTasks,
  );

  const [accepted, setAccepted] = useState<typeof deletion.preview>();

  const changed =
    deletion.preview?.tasks.filter((task) => task.changedFiles) ?? [];

  const discardChanges = !!deletion.preview && accepted === deletion.preview;

  const blocked =
    removeTasks &&
    (!deletion.confirmation || (changed.length > 0 && !discardChanges));

  useLayoutEffect(() => {
    setRemoveTasks(false);
    setDeleteAgentTasks(false);
  }, [dialog]);

  function toggleTasks(checked: boolean) {
    setRemoveTasks(checked);

    if (!checked) {
      setDeleteAgentTasks(false);
      setAccepted(undefined);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { confirmation } = deletion;

    if (busy || dialog.scope !== scopeVersion || blocked) {
      return;
    }

    controller.run(async () => {
      const removal = {
        deleteTasks: removeTasks,
        deleteAgentTasks,
        discardChanges,
        confirmation,
      };

      const removed =
        dialog.kind === "remove-missing"
          ? await controller.submit(() =>
              removeMissingProjects(controller, dialog.repositories, removal),
            )
          : await controller.projects.manage(
              dialog.project.repository,
              undefined,
              {
                ...removal,
                missing: dialog.project.missing,
              },
            );

      if (!removed && removeTasks) deletion.reload();
    });
  }

  const count = deletion.preview?.tasks.length ?? 0;

  return (
    <form className="remove-project-form" onSubmit={submit}>
      {children}
      <DeletionOption
        label="Also remove extension task data"
        help={
          selection.missing
            ? "Includes task history across all chats. Worktrees and branches stay. This can't be undone."
            : "Across all chats for this folder, including isolated worktrees and their local branches. This can't be undone."
        }
        checked={removeTasks}
        disabled={busy}
        onCheckedChange={toggleTasks}
      />
      <Presence show={removeTasks}>
        <TaskDeletionDetails
          review={deletion}
          disabled={busy}
          onIncludeSession={setDeleteAgentTasks}
        />
      </Presence>
      <Presence show={removeTasks && changed.length > 0}>
        <Notice
          tone="warning"
          heading="Uncommitted changes"
          message={
            changed.length === 1
              ? "Removing task data will discard edits in one worktree."
              : `Removing these tasks will discard edits in ${changed.length.toLocaleString()} worktrees.`
          }
        >
          {count > REVIEW_PAGE_SIZE && (
            <RemovalReview
              items={changed}
              label={
                changed.length === 1
                  ? "Review worktree"
                  : `Review ${changed.length.toLocaleString()} worktrees`
              }
              title="Worktrees with changes"
            />
          )}
          <label className="discard-changes">
            <Checkbox
              disabled={busy || !deletion.confirmation}
              checked={discardChanges}
              onCheckedChange={(checked) =>
                setAccepted(checked ? deletion.preview : undefined)
              }
            />
            {changed.length === 1
              ? "Discard these changes"
              : `Discard changes in all ${changed.length.toLocaleString()} worktrees`}
          </label>
        </Notice>
      </Presence>
      <FormFooter
        variant="danger"
        label={removalLabel(dialog, removeTasks ? count : 0)}
        disabled={blocked}
      />
    </form>
  );
}
