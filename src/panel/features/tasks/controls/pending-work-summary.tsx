import type { PendingWork } from "../../../../core/shared/tasks/deletion-contract.ts";
import { pendingWorkLines } from "./pending-work-lines.ts";

type PendingWorkSummaryProps = {
  /** The sentence that introduces the list. */
  lead: string;
  /** Each listed task's pending work, undefined for a task with none. */
  work: (PendingWork | undefined)[];
};

/**
 * Introduces and lists the work that stops before the tasks change: each step
 * for one task, or totals for several. Renders nothing when no task has
 * pending work.
 */
export function PendingWorkSummary({ lead, work }: PendingWorkSummaryProps) {
  const lines = pendingWorkLines(work);
  if (!lines.length) return null;

  return (
    <>
      <p className="form-note">{lead}</p>
      <ul className="pending-work" aria-label="Pending work">
        {lines.map(({ text, details }) => (
          <li key={text}>
            {text}
            {details && (
              <ul className="pending-work-details">
                {details.map((detail, index) => (
                  <li key={index} className="text-ellipsis">
                    {detail}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
