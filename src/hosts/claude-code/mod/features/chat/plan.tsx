import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import {
  planCollapseChoice,
  planCollapsed,
} from "../../../../../panel/features/tasks/plan/plan-collapse.ts";
import { Box, Button, Text } from "../../ui/elements.ts";
import { updateSession, view } from "../../ui/view.ts";

const MARKS: Record<PlanStep["status"], string> = {
  completed: "✓",
  in_progress: "▸",
  pending: "○",
};

type PlanStepsProps = {
  steps: PlanStep[];
  /** Shows only these steps, by index. */
  only?: number[];
};

/** A plan's steps with their status, in order. */
export const PlanSteps = ({ steps, only }: PlanStepsProps) => (
  <Box flexDirection="column">
    {steps.map(
      ({ content, status }, index) =>
        (!only || only.includes(index)) && (
          <Text
            dimColor={status === "completed"}
            bold={status === "in_progress"}
          >
            {MARKS[status]} {content}
          </Text>
        ),
    )}
  </Box>
);

type PlanCardProps = { taskId: string; plan: TaskPlan; working: boolean };

/** The worker's plan above the composer while it has steps left. */
export function PlanCard({ taskId, plan, working }: PlanCardProps) {
  const { controller } = view();
  const choice = controller.session.get("task", taskId).planCollapse;
  const collapsed = planCollapsed(plan, choice);
  const { done, total } = planProgress(plan.steps);

  const current =
    plan.steps.find((step) => step.status === "in_progress") ??
    plan.steps.find((step) => step.status === "pending");

  const title = plan.stale ? "Plan from before your last message" : "Plan";
  const label = collapsed && !plan.stale ? (current?.content ?? title) : title;

  return (
    <Box flexDirection="column">
      <Button
        key="plan"
        label={title}
        plain
        onPress={() =>
          updateSession("task", taskId, {
            planCollapse: planCollapseChoice(plan, !collapsed),
          })
        }
      >
        <Text wrap="truncate-end">
          {collapsed ? "▸" : "▾"} {label}
          <Text dimColor>
            {`  ${done} of ${total}${working || plan.stale ? "" : " · paused"}`}
          </Text>
        </Text>
      </Button>
      {!collapsed && (
        <Box paddingLeft={2}>
          <PlanSteps steps={plan.steps} />
        </Box>
      )}
    </Box>
  );
}
