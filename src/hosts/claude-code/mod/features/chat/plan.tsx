import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import {
  planCollapseChoice,
  planCollapsed,
} from "../../../../../panel/features/tasks/plan/plan-collapse.ts";
import { Card } from "../../ui/card.tsx";
import { disclosureLabel, DisclosureRow } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { RowButton, rowInset } from "../../ui/row-button.tsx";
import { updateSession, view } from "../../ui/view.ts";

const ICONS: Record<PlanStep["status"], IconName> = {
  completed: "done",
  in_progress: "current",
  pending: "pending",
};

type PlanStepsProps = {
  steps: PlanStep[];
  /** Shows only these steps, by index. */
  only?: number[];
  /** The worker is on the current step, so its icon turns. */
  working?: boolean;
};

/** A plan's steps with their status, in order. */
export const PlanSteps = ({ steps, only, working = false }: PlanStepsProps) => (
  <Box flexDirection="column" gap={0.4}>
    {steps.map(
      ({ content, status }, index) =>
        (!only || only.includes(index)) && (
          <Marked
            lines
            mark={
              working && status === "in_progress" ? (
                <Icon name="progress" size={14} spin={2400} />
              ) : (
                <Icon
                  name={ICONS[status]}
                  size={14}
                  dim={status !== "in_progress"}
                />
              )
            }
          >
            <Text
              dimColor={status === "completed"}
              weight={status === "in_progress" ? "medium" : "regular"}
            >
              {content}
            </Text>
          </Marked>
        ),
    )}
  </Box>
);

const isCollapsed = (taskId: string, plan: TaskPlan) =>
  planCollapsed(
    plan,
    view().controller.session.get("task", taskId).planCollapse,
  );

/** The card's height while each step takes one line. */
export const planCardRows = (taskId: string, plan: TaskPlan) =>
  isCollapsed(taskId, plan) ? 2.8 : 3.3 + plan.steps.length * 1.2;

type PlanCardProps = { taskId: string; plan: TaskPlan; working: boolean };

/** The worker's plan above the composer while it has steps left. */
export function PlanCard({ taskId, plan, working }: PlanCardProps) {
  const collapsed = isCollapsed(taskId, plan);
  const { done, total } = planProgress(plan.steps);

  const current =
    plan.steps.find((step) => step.status === "in_progress") ??
    plan.steps.find((step) => step.status === "pending");

  const title = plan.stale ? "Plan from before your last message" : "Plan";
  const label = collapsed && !plan.stale ? (current?.content ?? title) : title;

  return (
    <Card>
      <RowButton
        id="plan"
        label={disclosureLabel(title, !collapsed)}
        onPress={() =>
          updateSession("task", taskId, {
            planCollapse: planCollapseChoice(plan, !collapsed),
          })
        }
      >
        <DisclosureRow
          open={!collapsed}
          title={label}
          detail={`${done} of ${total}${working || plan.stale ? "" : " · paused"}`}
        />
      </RowButton>
      {!collapsed && (
        <Box paddingLeft={rowInset()}>
          <PlanSteps steps={plan.steps} working={working && !plan.stale} />
        </Box>
      )}
    </Card>
  );
}
