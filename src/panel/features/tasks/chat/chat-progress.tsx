import { currentActivityStatus } from "../../../../core/shared/tasks/activity/activity-status.ts";
import { pinnedPlan } from "../../../../core/shared/tasks/plan.ts";
import { rowStatus } from "../../../../core/shared/tasks/task-status.ts";
import { useSnapshot } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Presence } from "../../../shared/components/motion/presence.tsx";
import { TaskStatusIcon } from "../list/task-status-icon.tsx";
import { PlanCard } from "../plan/plan-card.tsx";
import { composerMode } from "./chat-model.ts";

type ChatProgressProps = {
  task?: Task;
  agentFooterRef: (node: HTMLDivElement | null) => void;
  /** Called after the plan card changes size. */
  onPlanResize?: () => void;
};

/** The worker's plan and what it is doing now, above the composer. */
export function ChatProgress({
  task,
  agentFooterRef,
  onPlanResize,
}: ChatProgressProps) {
  const { events } = useSnapshot(["events"]);

  let status: ReturnType<typeof rowStatus> | undefined;
  let activity: Task["live_activity"];

  if (task && composerMode(task) === "busy") {
    activity =
      task.status === "running" && events.length
        ? currentActivityStatus(events, task)
        : task.live_activity;

    status = rowStatus({ ...task, live_activity: activity });
    if (task.status === "running" && activity) status.label = activity.text;
  }

  const plan = pinnedPlan(task?.plan);

  // Input, a rate limit and compaction each stop work on the current step.
  const working =
    status?.kind === "running" && activity?.text !== "Compacting context";

  return (
    <>
      <div className="chat-progress-cards">
        <div className="chat-agent-slot" ref={agentFooterRef} />
        {/* Keyed so switching tasks swaps the card instead of animating it. */}
        {task && (
          <Presence key={task.id} show={Boolean(plan)}>
            {plan && (
              <PlanCard
                taskId={task.id}
                plan={plan}
                working={working}
                onResize={onPlanResize}
              />
            )}
          </Presence>
        )}
      </div>
      <div className="chat-working" role="status" aria-atomic="true">
        {status && (
          <>
            <TaskStatusIcon
              kind={status.kind}
              label={status.label}
              decorative
            />
            <span title={status.label}>{status.label}</span>
          </>
        )}
      </div>
    </>
  );
}
