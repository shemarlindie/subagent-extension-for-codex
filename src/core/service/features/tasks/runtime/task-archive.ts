import { logError } from "../../../platform/logging/logger.ts";
import type { Control } from "./control.ts";

/**
 * Archives or unarchives tasks, then their provider sessions in the
 * background. `sessions` settles once every session change finishes, fails
 * or is skipped. Archived tasks' files are cleaned up an hour later (see
 * `cleanArchivedTasks`).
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

  return { result, sessions };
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
