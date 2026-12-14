import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { showDesk, showPage } from "../inspector/navigation.ts";

const ICONS: Record<PlanStep["status"], IconName> = {
  completed: "done",
  in_progress: "current",
  pending: "pending",
};

type PlanStepsProps = {
  steps: PlanStep[];
  /** Keep each step to one line on the desk. */
  compact?: boolean;
  /** A recorded update can name just the changed steps. */
  only?: number[];
  /** The worker is on the current step, so its icon turns. */
  working?: boolean;
};

/** A plan's steps with their status, in order. */
export const PlanSteps = ({
  steps,
  compact,
  only,
  working = false,
}: PlanStepsProps) => (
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
              wrap={compact ? "truncate-end" : "wrap"}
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

const planTitle = (plan: TaskPlan) =>
  plan.stale ? "Plan from before your last message" : "Plan";

/** Preview the steps around the one in progress, with room for requests. */
export function PlanCard({
  plan,
  compact,
}: {
  plan: TaskPlan;
  compact: boolean;
}) {
  const { steps } = plan;
  const { done, total, current } = planProgress(steps);
  const title = planTitle(plan);
  const detail = `${done} of ${total}`;

  if (compact) {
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

  const index = steps.findIndex((step) => step.status === "in_progress");

  const start = Math.max(
    0,
    Math.min((index < 0 ? done : index) - 2, steps.length - 4),
  );

  return (
    <Card appearance="outline">
      <Box alignItems="center" columnGap="sm">
        <Box flexShrink={1}>
          <Text weight="medium">{title}</Text>
        </Box>
        <Help>{detail}</Help>
        <Box flexGrow={1} />
        <Action id="plan" quiet label="Full plan" onPress={openPlan} />
      </Box>
      <PlanSteps
        steps={steps.slice(start, start + 4)}
        compact
        working={!plan.stale}
      />
    </Card>
  );
}

/** The complete plan stays available in conversation history after the turn. */
export function FullPlan({ task }: { task: Task }) {
  const plan = task.plan;
  const progress = plan && planProgress(plan.steps);

  return (
    <Page
      title={plan ? planTitle(plan) : "Plan"}
      subtitle={task.title}
      backLabel="Task"
      onBack={showDesk}
      footer={
        <NavRow
          id="plan-activity"
          label="Activity"
          icon="current"
          onPress={() => showPage("activity")}
        />
      }
    >
      {plan && progress ? (
        <>
          <Text weight="semibold">
            {progress.done} of {progress.total} complete · Turn {task.turn}
          </Text>
          <PlanSteps
            steps={plan.steps}
            working={!plan.stale && task.status === "running"}
          />
        </>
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
