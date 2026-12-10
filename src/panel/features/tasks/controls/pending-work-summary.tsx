import type { PendingWork } from "../../../../core/shared/tasks/deletion-contract.ts";

type PendingWorkSummaryProps = {
  /** The sentence that introduces the list. */
  lead: string;
  /** Each listed task's pending work, undefined for a task with none. */
  work: (PendingWork | undefined)[];
};

type Line = { text: string; details?: string[] };

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** One task's pending work, step by step, naming its request and messages. */
function taskLines({ turn, request, queued }: PendingWork): Line[] {
  return [
    ...(turn ? [{ text: "Stop the current turn" }] : []),
    ...(request
      ? [{ text: "Dismiss the waiting request", details: [request] }]
      : []),
    ...(queued.length
      ? [
          {
            text: `Discard ${count(queued.length, "queued message")}`,
            details: queued,
          },
        ]
      : []),
  ];
}

/** Several tasks' pending work as totals. */
function batchLines(work: PendingWork[]): Line[] {
  const turns = work.filter((w) => w.turn).length;
  const requests = work.filter((w) => w.request).length;
  const queuing = work.filter((w) => w.queued.length);
  const messages = queuing.reduce((sum, w) => sum + w.queued.length, 0);

  return [
    ...(turns ? [{ text: `Stop ${count(turns, "turn")}` }] : []),
    ...(requests
      ? [{ text: `Dismiss ${count(requests, "waiting request")}` }]
      : []),
    ...(messages
      ? [
          {
            text: `Discard ${count(messages, "queued message")}${
              queuing.length > 1 ? ` from ${queuing.length} tasks` : ""
            }`,
          },
        ]
      : []),
  ];
}

/**
 * Introduces and lists the work that stops before the tasks change: each step
 * for one task, or totals for several. Renders nothing when no task has
 * pending work.
 */
export function PendingWorkSummary({ lead, work }: PendingWorkSummaryProps) {
  const pending = work.filter((w) => w !== undefined);
  const first = pending[0];
  if (!first) return null;

  const lines = work.length === 1 ? taskLines(first) : batchLines(pending);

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
