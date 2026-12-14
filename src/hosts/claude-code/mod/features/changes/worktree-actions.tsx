import { busyStatuses } from "../../../../../core/shared/tasks/model.ts";
import { worktreeCommands } from "../../../../../panel/features/changes/changes-text.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { showPage } from "../inspector/navigation.ts";
import { fileCount } from "./file-list.tsx";

/** The task's change read, full or counts, as far as cleanup needs it. */
type ChangeRead = { loading: boolean; error?: string; data?: object };

/** Whether a worktree task still has a worktree or local branch to clean up. */
const cleanupLeft = (task: Task) =>
  task.workspace_strategy === "worktree" &&
  Boolean(task.branch) &&
  !task.branch_deleted;

/** Why cleanup is unavailable. */
function cleanupWaits(task: Task) {
  const { chat } = view().state;

  if (busyStatuses.includes(task.status)) {
    return "Cleanup is available once the task stops.";
  }

  if (chat?.task === task.id && chat.missing) {
    return "Restore the missing checkout before changing its worktree or branch.";
  }

  return undefined;
}

/**
 * Whether a stopped task's cleanup can show: never while it runs, and only
 * after its changes were read.
 */
export const cleanupShown = (
  task: Task,
  read: ChangeRead | undefined,
): read is ChangeRead =>
  cleanupLeft(task) && !cleanupWaits(task) && Boolean(read?.data);

type CleanupProps = { task: Task; read: ChangeRead; quiet?: boolean };

/**
 * Removes the worktree, then deletes the local branch once that is gone. Show
 * it where `cleanupShown` allows. The service lists uncommitted edits and
 * asks before discarding them, and branch deletion always asks.
 */
export function WorktreeCleanup({ task, read, quiet }: CleanupProps) {
  const { controller, state } = view();
  const disabled = state.busy || read.loading || Boolean(read.error);

  return task.workspace_removed ? (
    <Action
      id="delete-branch"
      label="Delete local branch"
      quiet={quiet}
      disabled={disabled}
      onPress={() =>
        controller.open({ kind: "worktree", action: "delete-branch", task })
      }
    />
  ) : (
    <Action
      id="remove-worktree"
      label="Remove worktree"
      quiet={quiet}
      disabled={disabled}
      onPress={() => controller.changes.removeWorktree(task)}
    />
  );
}

/** What is left of the worktree once it or its branch is gone. */
function worktreeStatus(task: Task) {
  if (task.workspace_strategy !== "worktree") {
    return "This task works in the project folder.";
  }

  if (task.branch_deleted) {
    return "The worktree and its local branch were removed.";
  }

  return task.workspace_removed
    ? "The worktree was removed. Its local branch remains."
    : undefined;
}

/** A worktree task's branch and folder, the commands for them and their cleanup. */
export function Worktree({ task }: { task: Task }) {
  const { state } = view();

  const counts =
    state.changeCounts?.task === task.id ? state.changeCounts : undefined;

  const files = counts?.data?.files;
  const status = worktreeStatus(task);
  const commands = worktreeCommands(task);
  const reason = cleanupLeft(task) && cleanupWaits(task);

  return (
    <Page
      title="Worktree"
      subtitle={task.title}
      backLabel="Details"
      onBack={() => showPage("details")}
      footer={
        cleanupShown(task, counts) && (
          <Actions>
            <WorktreeCleanup task={task} read={counts} />
          </Actions>
        )
      }
    >
      {(status || commands.length > 0) && (
        <Box flexDirection="column" gap="xs">
          {status && <Help>{status}</Help>}
          {commands.map((command) => (
            <CommandLine {...command} />
          ))}
        </Box>
      )}
      <Box flexDirection="column" gap="xs">
        <NavRow
          id="worktree-changes"
          icon="diff-search"
          label="Recorded changes"
          detail={files === undefined ? undefined : fileCount(files)}
          onPress={() => showPage("changes")}
        />
        {reason && <Help>{reason}</Help>}
      </Box>
    </Page>
  );
}
