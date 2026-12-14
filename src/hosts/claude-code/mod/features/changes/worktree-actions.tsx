import { busyStatuses } from "../../../../../core/shared/tasks/model.ts";
import { worktreeCommands } from "../../../../../panel/features/changes/changes-text.ts";
import type {
  ChangeCountsState,
  ChangesState,
} from "../../../../../panel/features/changes/types.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action, type ActionProps } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { showPage, taskLinks } from "../inspector/navigation.ts";
import { fileCount } from "./file-list.tsx";

/** Offer cleanup after reading changes, or explain why it has to wait. */
export function worktreeCleanup(
  task: Task,
  read: ChangesState | ChangeCountsState | undefined,
): { action?: ActionProps; reason?: string } {
  const { state, controller } = view();

  if (
    task.workspace_strategy !== "worktree" ||
    !task.branch ||
    task.branch_deleted
  ) {
    return {};
  }

  if (busyStatuses.includes(task.status)) {
    return { reason: "Cleanup is available once the task stops." };
  }

  if (state.chat?.task === task.id && state.chat.missing) {
    return {
      reason:
        "Restore the missing checkout before changing its worktree or branch.",
    };
  }

  if (!read?.data) return {};
  const disabled = state.busy || read.loading || Boolean(read.error);

  // The branch can only be deleted once the worktree is gone.
  const action = task.workspace_removed
    ? {
        id: "delete-branch",
        label: "Delete local branch",
        onPress: () =>
          controller.open({ kind: "worktree", action: "delete-branch", task }),
      }
    : {
        id: "remove-worktree",
        label: "Remove worktree",
        onPress: () => controller.changes.removeWorktree(task),
      };

  return { action: { ...action, disabled } };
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
  const { action, reason } = worktreeCleanup(task, counts);

  return (
    <Page
      title="Worktree"
      subtitle={task.title}
      backLabel="Details"
      onBack={() => showPage("details")}
      footer={
        action && (
          <Actions>
            <Action {...action} />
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
          {...taskLinks.changes}
          label="Recorded changes"
          detail={files === undefined ? undefined : fileCount(files)}
        />
        {reason && <Help>{reason}</Help>}
      </Box>
    </Page>
  );
}
