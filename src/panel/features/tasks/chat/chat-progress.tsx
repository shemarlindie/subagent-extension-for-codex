import { pinnedPlan } from "../../../../core/shared/tasks/plan.ts";
import { useSnapshot } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Presence } from "../../../shared/components/motion/presence.tsx";
import { TaskStatusIcon } from "../list/task-status-icon.tsx";
import { PlanCard } from "../plan/plan-card.tsx";
import { chatStatus } from "./chat-model.ts";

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

  const status = chatStatus(task, events);
  const plan = pinnedPlan(task?.plan);

  // Input, a rate limit and compaction each stop work on the current step.
  const working =
    status?.kind === "running" && status.label !== "Compacting context";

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
