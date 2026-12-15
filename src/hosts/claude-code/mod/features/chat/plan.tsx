import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { showPage, taskHeading, taskLinks } from "../inspector/navigation.ts";

const ICONS: Record<PlanStep["status"], IconName> = {
  completed: "done",
  in_progress: "current",
  pending: "pending",
};

type PlanStepsProps = {
  steps: PlanStep[];
  /** A recorded update can name just the changed steps. */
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
                <Icon name="progress" spin={2400} />
              ) : (
                <Icon name={ICONS[status]} dim={status !== "in_progress"} />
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

const openPlan = () => showPage("plan");

/** Keep only the current step on the desk. */
export function PlanCard({ plan }: { plan: TaskPlan }) {
  const { steps } = plan;
  const { done, total, current } = planProgress(steps);
  const title = plan.stale ? "Previous plan" : "Plan";
  const detail = `${done} of ${total}`;

  return (
    <NavRow
      id="plan"
      icon="pending"
      label={plan.stale ? title : (current ?? title)}
      detail={detail}
      onPress={openPlan}
    />
  );
}

/** The complete plan stays available in conversation history after the turn. */
export function FullPlan({ task }: { task: Task }) {
  const plan = task.plan;
  const progress = plan && planProgress(plan.steps);

  return (
    <Page
      title={plan?.stale ? "Plan from before your last message" : "Plan"}
      {...taskHeading(task)}
      footer={<NavRow id="plan-activity" {...taskLinks.activity} />}
    >
      {plan && progress ? (
        <Box flexDirection="column" gap="sm">
          <Text weight="semibold">
            {progress.done} of {progress.total} complete · Turn {task.turn}
          </Text>
          <PlanSteps
            steps={plan.steps}
            working={!plan.stale && task.status === "running"}
          />
        </Box>
      ) : (
        <NavRow
          id="plan-history"
          label="View past plans in Conversation"
          onPress={() => showPage("conversation")}
        />
      )}
    </Page>
  );
}
