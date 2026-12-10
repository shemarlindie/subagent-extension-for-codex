import type { Task } from "../../../app/state/types.ts";
import { SkeletonShape } from "../../../shared/components/loading-skeleton/loading-skeleton.tsx";
import { taskMeta } from "./task-facts.ts";

/** Use the same text to measure the placeholder and display the task's limits. */
export function TaskDetailsMeta({
  task,
  loading,
}: {
  task?: Task;
  loading?: boolean;
}) {
  const values = taskMeta(task);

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
