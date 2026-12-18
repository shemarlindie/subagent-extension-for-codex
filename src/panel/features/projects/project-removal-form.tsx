import {
  useLayoutEffect,
  useRef,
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
import { Button } from "../../shared/components/button/button.tsx";
import { Checkbox } from "../../shared/components/checkbox/checkbox.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { DialogHeading } from "../../shared/dialogs/dialog-heading.tsx";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { DeletionOption } from "../tasks/controls/deletion-option.tsx";
import type { ReviewKind } from "../tasks/controls/removal-list.ts";
import { RemovalReview } from "../tasks/controls/removal-review.tsx";
import { TaskDeletionDetails } from "../tasks/controls/task-deletion-details.tsx";
import { removalCount } from "../tasks/controls/task-deletion.ts";
import { useTaskDeletionPreview } from "../tasks/controls/use-task-deletion-preview.ts";
import { removeMissingProjects } from "./project-mutation.ts";

type ProjectRemovalFormProps = {
  dialog: RemoveProjectDialog | RemoveMissingDialog;
  title: string;
  children: ReactNode;
};

const INLINE_LIMIT = 5;

function removalSelection(dialog: ProjectRemovalFormProps["dialog"]) {
  if (dialog.kind === "remove-missing") return { missing: dialog.repositories };
  const { repository, missing } = dialog.project;

  return missing ? { missing: [repository] } : { repository };
}

function removalLabel(folders: number, tasks: number) {
  const project = folders > 1 ? removalCount(folders, "project") : "project";

  return tasks
    ? `Remove ${project} and ${removalCount(tasks, "task")}`
    : `Remove ${project}`;
}

/** Both removal flows start with approvals only. The preview binds the optional deletion to exact folders. */
export function ProjectRemovalForm({
  dialog,
  title,
  children,
}: ProjectRemovalFormProps) {
  const controller = useController();
  const { busy, scopeVersion } = useSnapshot(["busy", "scopeVersion"]);
  const [removeTasks, setRemoveTasks] = useState(false);
  const [deleteAgentTasks, setDeleteAgentTasks] = useState(false);
  const [review, setReview] = useState<ReviewKind>();
  const trigger = useRef<HTMLButtonElement>(null);
  const selection = removalSelection(dialog);

  const deletion = useTaskDeletionPreview(
    selection,
    deleteAgentTasks,
    removeTasks,
  );

  const { preview, confirmation } = deletion;
  const [accepted, setAccepted] = useState<typeof preview>();
  const tasks = preview?.tasks ?? [];
  const reviewTasks = tasks.length > INLINE_LIMIT;
  const changed = tasks.filter((task) => task.changedFiles);
  const worktrees = removalCount(changed.length, "worktree");
  const folders = selection.missing?.length ?? 1;
  const discardChanges = !!preview && accepted === preview;

  const blocked =
    removeTasks && (!confirmation || (changed.length > 0 && !discardChanges));

  useLayoutEffect(() => {
    setReview(undefined);
    setRemoveTasks(false);
    setDeleteAgentTasks(false);
  }, [dialog]);

  useLayoutEffect(() => {
    if (!review && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [review]);

  function openReview(kind: ReviewKind, button: HTMLButtonElement) {
    trigger.current = button;
    setReview(kind);
  }

  function reviewButton(kind: ReviewKind, count: string) {
    return (
      <Button
        variant="text"
        underline
        className="removal-review-trigger"
        aria-label={`Review ${count}`}
        disabled={busy || (kind !== "folders" && deletion.checking)}
        onClick={(event) => openReview(kind, event.currentTarget)}
      >
        {kind === "folders" ? "Review " : null}
        {count}
      </Button>
    );
  }

  function toggleTasks(checked: boolean) {
    setRemoveTasks(checked);

    if (!checked) {
      setDeleteAgentTasks(false);
      setAccepted(undefined);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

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

  return (
    <>
      {review ? (
        <RemovalReview
          key={review}
          kind={review}
          tasks={tasks}
          changed={changed}
          folders={selection.missing}
          onChange={setReview}
        />
      ) : (
        <DialogHeading title={title} />
      )}
      <form
        hidden={!!review}
        className="remove-project-form motion-swap"
        onSubmit={submit}
      >
        <div className="remove-project-options">
          {children}
          {dialog.kind === "remove-missing" &&
            (folders > INLINE_LIMIT ? (
              reviewButton("folders", removalCount(folders, "folder"))
            ) : (
              <ul>
                {dialog.repositories.map((path) => (
                  <li key={path}>
                    <code className="managed-project-path">{path}</code>
                  </li>
                ))}
              </ul>
            ))}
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
              reviewAction={
                reviewTasks &&
                reviewButton("tasks", removalCount(tasks.length, "task"))
              }
            />
          </Presence>
          <Presence show={removeTasks && changed.length > 0}>
            <Notice
              tone="warning"
              heading="Uncommitted changes"
              message={
                <>
                  Removing task data will discard edits in{" "}
                  {reviewTasks ? reviewButton("changes", worktrees) : worktrees}
                  .
                </>
              }
            >
              <label className="discard-changes">
                <Checkbox
                  disabled={busy || !confirmation}
                  checked={discardChanges}
                  onCheckedChange={(checked) =>
                    setAccepted(checked ? preview : undefined)
                  }
                />
                {changed.length === 1
                  ? "Discard these changes"
                  : `Discard changes in all ${worktrees}`}
              </label>
            </Notice>
          </Presence>
        </div>
        <FormFooter
          variant="danger"
          label={removalLabel(folders, removeTasks ? tasks.length : 0)}
          disabled={blocked}
        />
      </form>
    </>
  );
}
