import type {
  TaskDeletionTarget,
  TaskSessionDeletionTarget,
} from "../../../../core/shared/tasks/deletion-contract.ts";
import { SessionDeletionResources } from "./session-deletion-resources.tsx";
import { TaskDeletionPath } from "./task-deletion-path.tsx";

type TaskResourcesToRemoveProps = {
  task: TaskDeletionTarget;
  session?: TaskSessionDeletionTarget;
};

/** Lists remaining workspace and provider resources for a selected task. */
export function TaskResourcesToRemove({
  task,
  session,
}: TaskResourcesToRemoveProps) {
  return (
    <ul aria-label={`Resources to remove for ${task.title}`}>
      {task.worktree && (
        <li>
          Worktree folder and all contents, including uncommitted files:{" "}
          <TaskDeletionPath
            path={task.worktree}
            symlinks={task.worktreeSymlinks}
          />
        </li>
      )}
      {task.branch && (
        <li>
          Local Git branch: <code>{task.branch}</code>
        </li>
      )}
      {session && <SessionDeletionResources session={session} />}
    </ul>
  );
}
