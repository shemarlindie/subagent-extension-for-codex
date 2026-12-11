import { archivable } from "../../../../../core/shared/tasks/archive.ts";
import { pendingWork } from "../../../../../core/shared/tasks/pending-work.ts";
import type {
  ArchiveDialog,
  DeleteDialog,
  HandoffDialog,
  Task,
  WorktreeDialog,
} from "../../../../../panel/app/state/types.ts";
import { quote } from "../../../../../panel/app/state/undo-history.ts";
import { confirmWorktree } from "../../../../../panel/features/changes/confirm-worktree.ts";
import { handoffMessage } from "../../../../../panel/features/tasks/controls/handoff-message.ts";
import { deleteTasks } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Bullet } from "../../ui/bullet.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Warning } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { view } from "../../ui/view.ts";
import { PermissionRequest } from "../chat/pending-input.tsx";
import { DeletionDetails, deletionReview } from "./deletion-details.tsx";
import { dialogField } from "./dialog-field.ts";
import { PendingWork } from "./pending-work.tsx";

/** Sends this session a message about a task, a reply or a file. */
export function HandoffForm({ dialog }: { dialog: HandoffDialog }) {
  const { controller } = view();

  const [message, setMessage] = dialogField(
    "handoff",
    "message",
    handoffMessage(dialog.task, dialog.target),
  );

  const send = () =>
    controller.submit(async () => {
      await controller.transport.send?.(message);
    });

  return (
    <Box flexDirection="column" gap="md">
      <Field
        id="handoff-message"
        placeholder="Message"
        rows={12}
        value={message}
        onInput={setMessage}
      />
      <FormFooter
        label="Send to conversation"
        dismissLabel="Close"
        disabled={!message.trim()}
        onSubmit={send}
      />
    </Box>
  );
}

/** Confirms deleting a task, with a choice to delete the provider's session too. */
export function DeleteForm({ dialog }: { dialog: DeleteDialog }) {
  const { controller } = view();
  const ids = [dialog.task.id];

  const [includeSession, setIncludeSession] = dialogField(
    "delete",
    "deleteAgentTask",
    false,
  );

  const review = deletionReview(ids, includeSession);
  const confirmation = review.value?.confirmation;

  const remove = () =>
    controller.submit(
      async () => {
        if (!confirmation) return;

        try {
          await deleteTasks(controller, ids, includeSession, confirmation);
        } catch (error) {
          review.reload();
          throw error;
        }
      },
      false,
      () => controller.selection.back(),
    );

  return (
    <Box flexDirection="column" gap="md">
      <Text>
        Delete this task and the resources listed below? This can't be undone.
      </Text>
      <DeletionDetails
        single
        review={review}
        onIncludeSession={setIncludeSession}
      />
      <FormFooter
        label="Delete task"
        disabled={!confirmation}
        onSubmit={remove}
      />
    </Box>
  );
}

/** Lists the pending work that stops before the tasks are archived. */
export function ArchiveForm({ dialog }: { dialog: ArchiveDialog }) {
  const { controller, state } = view();

  const tasks = dialog.tasks.map(
    (task) => state.tasks.find(({ id }) => id === task.id) ?? task,
  );

  const single = tasks.length === 1 ? tasks[0] : undefined;

  const archive = () =>
    controller.submit(async () => {
      const { failure } = await controller.taskActions.archive.setArchived(
        tasks,
        true,
        true,
      );

      if (failure) throw failure.error;
    });

  return (
    <Box flexDirection="column" gap="md">
      {tasks.every(archivable) ? (
        <Text>Nothing needs to stop now.</Text>
      ) : (
        <Box flexDirection="column" gap="xs">
          <PendingWork
            lead={
              single
                ? `Archiving ${quote(single.title)} also does the following:`
                : "Archiving these tasks also does the following:"
            }
            work={tasks.map(pendingWork)}
          />
          <Help>
            Undo unarchives {single ? "the task" : "the tasks"} but doesn't
            restore these.
          </Help>
        </Box>
      )}
      <FormFooter
        label={single ? "Stop and archive" : `Stop and archive ${tasks.length}`}
        onSubmit={archive}
      />
    </Box>
  );
}

/** Confirms removing a worktree with uncommitted changes, or deleting a branch. */
export function WorktreeForm({ dialog }: { dialog: WorktreeDialog }) {
  const { controller, local } = view();
  const key = "dialog:worktree";
  const confirmation = local.get(key, dialog);
  const { action, task, warning, files = [] } = confirmation;
  const remove = action === "remove";

  const label = remove ? "Discard changes and remove" : "Delete local branch";

  const confirm = () =>
    controller.submit(async () => {
      const again = await confirmWorktree(controller, confirmation);
      if (!again) return;
      local.set(key, again);

      return false as const;
    });

  return (
    <Box flexDirection="column" gap="md">
      {warning && <Warning>{warning}</Warning>}
      {!warning && remove && (
        <Box flexDirection="column" gap="xs">
          <Text>
            The worktree has uncommitted changes. Removing it discards them;
            commits stay on branch {task.branch}.
          </Text>
          {files.map((file) => (
            <Bullet>
              <Text mono size="footnote">
                {file}
              </Text>
            </Bullet>
          ))}
        </Box>
      )}
      {!remove && (
        <Text>
          Delete local branch {task.branch} and the commits only it holds?
          Remote branches stay. This can't be undone.
        </Text>
      )}
      <FormFooter
        label={warning ? "Remove worktree" : label}
        onSubmit={confirm}
      />
    </Box>
  );
}

/** Answers a permission request from the task list. */
export function RespondForm({ task }: { task: Task }) {
  const { state } = view();
  // The request may change or end while the form is open.
  const current = state.tasks.find(({ id }) => id === task.id) ?? task;

  return (
    <Box flexDirection="column" gap="md">
      {current.pending_input ? (
        <PermissionRequest task={current} request={current.pending_input} />
      ) : (
        <Text>This request was answered.</Text>
      )}
    </Box>
  );
}
