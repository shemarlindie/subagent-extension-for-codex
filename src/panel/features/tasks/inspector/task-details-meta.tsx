import type { Task } from "../../../app/state/types.ts";
import { SkeletonShape } from "../../../shared/components/loading-skeleton/loading-skeleton.tsx";
import { hasRevision } from "../task-workspace.ts";

/** Use the same text to measure the placeholder and display the task's limits. */
export function TaskDetailsMeta({
  task,
  loading,
}: {
  task?: Task;
  loading?: boolean;
}) {
  const project = task
    ? [
        task.repository.split("/").at(-1),
        ...(hasRevision(task) ? [task.revision] : []),
        task.workspace_strategy === "current_repo"
          ? "project folder"
          : "isolated worktree",
      ].join(" · ")
    : "repository · revision · isolated worktree";

  const runtime = task?.budget.max_runtime_minutes;
  const cost = task?.budget.max_cost_usd;

  const values = {
    project,
    runtime:
      runtime === null ? "No runtime limit" : `${runtime ?? 20} min limit`,
    cost: cost === null ? "No cost limit" : `$${cost ?? 10} budget`,
  };

  return (
    <div className="meta">
      {Object.entries(values).map(([key, text]) => (
        <span key={key} className={`task-details-meta-${key}`}>
          {loading ? (
            <SkeletonShape
              className={`task-details-skeleton-meta-${key === "project" ? "project" : "limit"}`}
              measureText={text}
            />
          ) : (
            text
          )}
        </span>
      ))}
    </div>
  );
}
