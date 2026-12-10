import type { Controller } from "../../app/state/controller.ts";
import type { WorktreeDialog } from "../../app/state/types.ts";
import type { WorktreeRemoval } from "./types.ts";

/**
 * Removes the confirmed worktree or deletes its branch, then reads the task's
 * changes again. Returns what to confirm next when the worktree changed or a
 * crashed turn may still use it.
 */
export async function confirmWorktree(
  controller: Controller,
  confirmation: WorktreeDialog,
): Promise<WorktreeDialog | undefined> {
  const { action, task, warning, crashTurn, changesVersion } = confirmation;

  if (action === "remove") {
    const result = await controller.tool<WorktreeRemoval>(
      "app_remove_worktree",
      {
        task_id: task.id,
        force: !warning,
        crash_turn: crashTurn,
        changes_version: changesVersion,
      },
    );

    if (result.status === "confirmation_required") {
      return {
        ...confirmation,
        warning: result.warning,
        crashTurn: result.crash_turn,
      };
    }

    if (result.status === "uncommitted") {
      return {
        ...confirmation,
        warning: undefined,
        files: result.files,
        changesVersion: result.changes_version,
      };
    }
  } else {
    await controller.tool("app_delete_branch", { task_id: task.id });
  }

  await controller.changes.loadChanges();
  await controller.changes.loadCounts();

  return undefined;
}
