import { busyStatuses } from "../../../../../core/shared/tasks/model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

type WorktreeActionsProps = {
  task: Task;
  /** The task's change read, full or counts. */
  changes: { loading: boolean; error?: string; data?: object } | undefined;
};

/** Removes a finished task's worktree, then its branch once that is gone. */
export function WorktreeActions({ task, changes }: WorktreeActionsProps) {
  const { controller, state } = view();

  if (
    task.workspace_strategy !== "worktree" ||
    !task.branch ||
    task.branch_deleted ||
    !changes?.data
  ) {
    return null;
  }

  const running = busyStatuses.includes(task.status);

  const disabled =
    state.busy || running || changes.loading || Boolean(changes.error);

  return (
    <Box columnGap="sm" alignItems="center">
      {task.workspace_removed ? (
        <Action
          id="delete-branch"
          label="Delete local branch"
          disabled={disabled}
          onPress={() =>
            controller.open({ kind: "worktree", action: "delete-branch", task })
          }
        />
      ) : (
        <Action
          id="remove-worktree"
          label="Remove worktree"
          disabled={disabled}
          onPress={() => controller.changes.removeWorktree(task)}
        />
      )}
      {running && <Help>Available once the task stops.</Help>}
    </Box>
  );
}
