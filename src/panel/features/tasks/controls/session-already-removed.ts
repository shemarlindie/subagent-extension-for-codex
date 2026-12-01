import type { TaskSessionDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";

/** Whether the provider verified that the selected session has nothing left to remove. */
export function sessionAlreadyRemoved(session: TaskSessionDeletionTarget) {
  return session.tree
    ? session.tree.absent === true
    : session.resources.length === 0;
}
