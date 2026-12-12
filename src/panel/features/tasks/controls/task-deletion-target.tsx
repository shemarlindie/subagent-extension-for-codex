import { Collapsible } from "@base-ui/react/collapsible";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { Chevron } from "../../../shared/components/chevron.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { CheckoutLabel } from "../../projects/checkout-label.tsx";
import { sessionAlreadyRemoved } from "./session-already-removed.ts";
import { SessionDeletionResources } from "./session-deletion-resources.tsx";
import { removalCount } from "./task-deletion.ts";
import { TaskResourcesToRemove } from "./task-resources-to-remove.tsx";

type TaskDeletionTargetItemProps = {
  task: TaskDeletionTarget;
  defaultOpen?: boolean;
  showRepository?: boolean;
  review?: { open: boolean; onOpenChange: (value: boolean) => void };
};

function changedFilesLabel(count: number, untracked = 0) {
  const files = removalCount(count, "changed file");

  return untracked
    ? `${files} (${untracked.toLocaleString()} untracked)`
    : files;
}

export function TaskDeletionTargetItem({
  task,
  defaultOpen,
  showRepository,
  review,
}: TaskDeletionTargetItemProps) {
  const retained = task.retainedWorktree;

  const removedSession =
    task.session && sessionAlreadyRemoved(task.session)
      ? task.session
      : undefined;

  const removedTree = removedSession?.tree;
  const pendingSession = removedSession ? undefined : task.session;
  const hasResources = task.worktree || task.branch || pendingSession;

  const label = (
    <TargetLabel
      task={task}
      review={review}
      showRepository={showRepository}
      removedSession={!!removedSession}
    />
  );

  if (!review && !hasResources && !retained && !removedTree) {
    return <div className="task-deletion-plain">{label}</div>;
  }

  return (
    <Collapsible.Root defaultOpen={defaultOpen} {...review}>
      <Collapsible.Trigger className="task-deletion-trigger">
        <Chevron size={9} />
        {label}
      </Collapsible.Trigger>
      {task.worktreeWarning && (
        <p className="form-note task-deletion-warning">
          {task.worktreeWarning}
        </p>
      )}
      <Collapsible.Panel className="collapse-panel">
        <div className="task-deletion-resources">
          {review && <code>{task.id}</code>}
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
          {retained && (
            <>
              <span className="task-deletion-group" aria-hidden>
                Will remain
              </span>
              <ul aria-label="Will remain">
                {retained.worktree && (
                  <li>
                    {retained.missingCheckout
                      ? "Worktree (checkout missing)"
                      : "Worktree outside the managed folder"}
                    : <code>{retained.worktree}</code>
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
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

type TargetLabelProps = Pick<
  TaskDeletionTargetItemProps,
  "task" | "showRepository" | "review"
> & {
  removedSession: boolean;
};

function TargetLabel({
  task,
  review,
  showRepository,
  removedSession,
}: TargetLabelProps) {
  const retained = task.retainedWorktree;
  const branch = task.branch ?? retained?.branch;
  const path = task.worktree ?? retained?.worktree ?? task.repository;

  return (
    <span className="task-deletion-label">
      <strong>{task.title}</strong>
      {!review && <code>{task.id}</code>}
      {review &&
        (branch ? (
          <CheckoutLabel
            className="review-location"
            label={branch}
            checkout={{
              repository: path,
              checkout_branch: branch,
            }}
          />
        ) : (
          <span className="review-location">
            <Icon name="folder" size={11} />
            {path}
          </span>
        ))}
      {(showRepository ||
        (review && !task.worktree && (branch || retained?.worktree))) && (
        <code>{task.repository}</code>
      )}
      {task.changedFiles && (
        <>
          {!review && <code>{task.branch}</code>}
          <span className="form-note changed-files">
            {changedFilesLabel(task.changedFiles, task.untrackedFiles)}
          </span>
        </>
      )}
      {removedSession && (
        <span className="form-note">Provider session already removed</span>
      )}
    </span>
  );
}
