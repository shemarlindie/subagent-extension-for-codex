import type { Task } from "../../../../shared/tasks/model.ts";
import type { Control } from "./control.ts";

/**
 * Runs a change to a stopped task's worktree or branch. A message sent
 * meanwhile stays queued, and its turn starts once the change finishes.
 */
async function changeWorktree<T>(
  c: Control,
  owner: string,
  id: string,
  change: (t: Task) => Promise<T>,
) {
  const t = c.idleWorktreeTask(owner, id);

  try {
    return await c.worktreeChanges.track(id, change(t));
  } finally {
    void c.schedule();
  }
}

/**
 * Removes a task's worktree and keeps its branch. With uncommitted changes, it
 * removes nothing and lists them, unless `force` is set.
 */
export function removeTaskWorktree(
  c: Control,
  owner: string,
  id: string,
  force = false,
  crashTurn?: number,
  changesVersion?: string,
) {
  return changeWorktree(c, owner, id, async (t) => {
    if (t.error_code === "execution_lost" && t.turn !== crashTurn) {
      return {
        status: "confirmation_required" as const,
        warning: t.error,
        crash_turn: t.turn,
      };
    }

    const result = await c.workspaces.removeWorktree(t, force, changesVersion);

    if (result.status === "removed") {
      // A message sent during the removal changed the stored task.
      const current = c.store.get(id, owner);
      current.workspace_removed = true;
      c.store.save(current);

      c.store.event(current, "task.worktree_removed", {
        path: current.workspace,
        branch: current.branch,
        forced: force,
      });
    }

    return result;
  });
}

/** Deletes a task's branch, once its worktree is removed. */
export function deleteTaskBranch(c: Control, owner: string, id: string) {
  return changeWorktree(c, owner, id, async (t) => {
    await c.workspaces.deleteBranch(t);
    const current = c.store.get(id, owner);
    current.branch_deleted = true;
    c.store.save(current);
    c.store.event(current, "task.branch_deleted", { branch: current.branch });

    return { status: "deleted" as const };
  });
}
