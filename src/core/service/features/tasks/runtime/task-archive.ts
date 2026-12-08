import { logError } from "../../../platform/logging/logger.ts";
import type { Control } from "./control.ts";
import { removeTaskWorktree } from "./task-worktree.ts";
import { recordTaskTiming } from "./timing.ts";

/**
 * Archives or unarchives tasks, then their provider sessions in the
 * background. Archiving also removes each archived task's empty visual
 * folders, and its worktree when it has no uncommitted changes, keeping the
 * branch. `cleanup` settles once every change finishes, fails or is skipped.
 */
export function setTasksArchived(
  c: Control,
  owner: string,
  ids: string[],
  archived: boolean,
) {
  const result = c.archive.setArchived(owner, ids, archived);

  // Session changes run in request order, so an undo is applied last.
  const sessions = Promise.all(
    result.task_ids.map((id) =>
      c.sessionArchiving
        .enqueue(id, () => archiveSession(c, owner, id, archived))
        .then(() => c.schedule()),
    ),
  );

  const cleanup = archived
    ? sessions.then(() => {
        pruneTaskFolders(c, owner, result.task_ids);

        return removeWorktrees(c, owner, result.task_ids);
      })
    : sessions;

  return { result, cleanup };
}

/**
 * Archives or unarchives one recorded provider session. Failures leave the local archive state intact.
 */
async function archiveSession(
  c: Control,
  owner: string,
  id: string,
  archived: boolean,
) {
  if (c.stopped) return;

  try {
    const t = c.store.find(id, owner, archived ? "only" : "exclude");
    const provider = t && c.providers.get(t.provider);

    // Only a session recorded on this host can be found here.
    if (
      !t?.session_id ||
      c.active.has(id) ||
      t.error_code === "execution_lost" ||
      !t.session_state_ref ||
      t.session_owner !== c.sessionOwner(t.provider) ||
      !provider?.setSessionArchived
    ) {
      return;
    }

    await provider.setSessionArchived(t, archived);
  } catch (error) {
    logError("task.archive_session_failed", error, { task_id: id });
  }
}

/**
 * Removes the empty visual folders every turn creates, and task folders left
 * empty. A turn creates them again if the task continues. Attachment folders
 * stay, since a follow-up can be writing its first attachment.
 */
function pruneTaskFolders(c: Control, owner: string, ids: string[]) {
  for (const id of ids) {
    // An undo or a continued task can follow the archive.
    if (c.stopped || c.active.has(id) || !c.store.find(id, owner, "only")) {
      continue;
    }

    try {
      c.visuals.prune(id);
    } catch (error) {
      logError("task.archive_folder_prune_failed", error, { task_id: id });
    }
  }
}

/**
 * Removes the tasks' clean worktrees one at a time, until shutdown. Nothing
 * awaits it in production, so each task's failure is logged and never thrown.
 */
async function removeWorktrees(c: Control, owner: string, ids: string[]) {
  const started = performance.now();
  let worktrees = 0;
  let removed = 0;

  for (const id of ids) {
    if (c.stopped) break;

    try {
      // The task can be deleted while earlier worktrees are removed, or have
      // a removal running from an earlier archive.
      const t = c.store.find(id, owner);

      if (
        t?.workspace_strategy !== "worktree" ||
        !t.workspace ||
        c.active.has(id) ||
        t.error_code === "execution_lost" ||
        t.workspace_removed ||
        c.worktreeChanges.has(id)
      ) {
        continue;
      }

      worktrees++;
      const { status } = await removeTaskWorktree(c, owner, id);
      if (status === "removed") removed++;
    } catch (error) {
      logError("task.archive_worktree_removal_failed", error, { task_id: id });
    }
  }

  if (!worktrees) return;

  recordTaskTiming({
    phase: "archive_cleanup",
    duration_ms: performance.now() - started,
    worktree_count: worktrees,
    removed_count: removed,
  });
}
