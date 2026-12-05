import { logError } from "../../../platform/logging/logger.ts";
import type { Control } from "./control.ts";
import { removeTaskWorktree, type WorktreeContext } from "./task-worktree.ts";
import { recordTaskTiming } from "./timing.ts";

/** Serializes native archive calls and holds the affected tasks against new turns. */
export class SessionArchives {
  private last = Promise.resolve();
  private pending = new Map<string, Promise<void>>();

  has(id: string) {
    return this.pending.has(id);
  }

  /** Waits for accepted native changes before shutdown or resource removal. */
  async settle(ids: Iterable<string> = this.pending.keys()) {
    for (const id of [...ids]) await this.pending.get(id);
  }

  /** Queues a change. The callback must handle hook failures so later changes can run. */
  run(id: string, change: () => Promise<void>) {
    const next = this.last.then(change).finally(() => {
      if (this.pending.get(id) === next) this.pending.delete(id);
    });

    this.last = next;
    this.pending.set(id, next);

    return next;
  }
}

type ArchiveContext = Pick<
  Control,
  "archive" | "stopped" | "providers" | "sessionOwner" | "sessionArchiving"
> &
  WorktreeContext;

/**
 * Archives or unarchives tasks, then their provider sessions in the
 * background. Archiving also removes each archived task's worktree when it has
 * no uncommitted changes, keeping the branch. `cleanup` settles once every
 * change finishes, fails or is skipped.
 */
export function setTasksArchived(
  c: ArchiveContext,
  owner: string,
  ids: string[],
  archived: boolean,
) {
  const result = c.archive.setArchived(owner, ids, archived);

  // Session changes run in request order, so an undo is applied last.
  const sessions = Promise.all(
    result.task_ids.map((id) =>
      c.sessionArchiving
        .run(id, () => archiveSession(c, owner, id, archived))
        .then(() => c.schedule()),
    ),
  );

  const cleanup = archived
    ? sessions.then(() => removeWorktrees(c, owner, result.task_ids))
    : sessions;

  return { result, cleanup };
}

/**
 * Archives or unarchives one recorded provider session. Failures leave the local archive state intact.
 */
async function archiveSession(
  c: ArchiveContext,
  owner: string,
  id: string,
  archived: boolean,
) {
  if (c.stopped) return;

  try {
    const t = c.store.find(id, owner);
    const provider = t && c.providers.get(t.provider);

    // Only a session recorded on this host can be found here.
    if (
      !t?.session_id ||
      t.execution ||
      t.error_code === "execution_lost" ||
      !t.session_state_ref ||
      t.session_owner !== c.sessionOwner(t.provider) ||
      !provider?.setSessionArchived ||
      c.archive.times(owner, { ids: [id] }).has(id) !== archived
    ) {
      return;
    }

    await provider.setSessionArchived(t, archived);
  } catch (error) {
    logError("task.archive_session_failed", error, { task_id: id });
  }
}

/**
 * Removes the tasks' clean worktrees one at a time, until shutdown. Nothing
 * awaits it in production, so each task's failure is logged and never thrown.
 */
async function removeWorktrees(
  c: ArchiveContext,
  owner: string,
  ids: string[],
) {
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
        t.execution ||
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
