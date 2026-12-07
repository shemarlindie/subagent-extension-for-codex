import { Collapsible } from "@base-ui/react/collapsible";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { Chevron } from "../../../shared/components/chevron.tsx";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";
import { SessionDeletionResources } from "./session-deletion-resources.tsx";
import { TaskResourcesToRemove } from "./task-resources-to-remove.tsx";

type TaskDeletionTargetItemProps = {
  task: TaskDeletionTarget;
  defaultOpen: boolean;
};

export function TaskDeletionTargetItem({
  task,
  defaultOpen,
}: TaskDeletionTargetItemProps) {
  const retained = task.retainedWorktree;

  const removedSession =
    task.session && sessionAlreadyRemoved(task.session)
      ? task.session
      : undefined;

  const removedTree = removedSession?.tree;
  const pendingSession = removedSession ? undefined : task.session;
  const hasResources = task.worktree || task.branch || pendingSession;

  const hasRetained = retained?.worktree || retained?.branch;

  const label = (
    <span className="task-deletion-label">
      <strong>{task.title}</strong>
      <code>{task.id}</code>
      {removedSession && (
        <span className="form-note">Provider session already removed</span>
      )}
    </span>
  );

  if (!hasResources && !hasRetained && !removedTree) {
    return <li className="task-deletion-plain">{label}</li>;
  }

  return (
    <Collapsible.Root render={<li />} defaultOpen={defaultOpen}>
      <Collapsible.Trigger className="task-deletion-trigger">
        <Chevron size={9} />
        {label}
      </Collapsible.Trigger>
      {task.worktreeWarning && (
        <p className="form-note task-deletion-warning">
          {task.worktreeWarning}
        </p>
      )}
      <Collapsible.Panel className="task-deletion-resources">
        {hasResources && (
          <TaskResourcesToRemove task={task} session={pendingSession} />
        )}
        {removedTree && (
          <>
            <span className="task-deletion-group" aria-hidden>
              Already removed
            </span>
            <ul aria-label={`Already removed sessions for ${task.title}`}>
              <SessionDeletionResources session={removedSession} />
            </ul>
          </>
        )}
        {hasRetained && (
          <>
            <span className="task-deletion-group" aria-hidden>
              Will remain
            </span>
            <ul aria-label="Will remain">
              {retained.worktree && (
                <li>
                  Worktree outside the managed folder:{" "}
                  <code>{retained.worktree}</code>
                </li>
              )}
              {retained.branch && (
                <li>
                  Local Git branch: <code>{retained.branch}</code>
                </li>
              )}
            </ul>
          </>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
