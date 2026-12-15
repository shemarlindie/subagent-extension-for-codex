import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  currentPlanStep,
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { actionPress } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { isShort } from "../../ui/view.ts";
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
              <Icon
                name={
                  working && status === "in_progress"
                    ? "working"
                    : ICONS[status]
                }
                dim={status !== "in_progress"}
              />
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

/** Show the active step or a link to the plan on the desk. */
export function PlanCard({
  plan,
  working,
}: {
  plan: TaskPlan;
  working: boolean;
}) {
  const { steps, stale } = plan;
  const current = stale ? undefined : currentPlanStep(steps);
  const icon = working ? "working" : "progress";
  const count = current?.number ?? planProgress(steps).done;
  const detail = `${count} of ${steps.length}`;

  if (!current || isShort()) {
    return (
      <NavRow
        id="plan"
        icon={current ? icon : "pending"}
        label={current?.content ?? (stale ? "Previous plan" : "Plan")}
        detail={detail}
        onPress={openPlan}
      />
    );
  }

  return (
    <Button
      key="plan"
      label={`Current step ${detail}: ${current.content}`}
      plain
      onPress={actionPress(openPlan)}
    >
      <Card appearance="outline">
        <Box alignItems="center" columnGap={1}>
          <Text weight="semibold">Current step</Text>
          <Box flexGrow={1} />
          <Help>{detail}</Help>
          <Icon name="closed" size={13} dim />
        </Box>
        <Marked lines mark={<Icon name={icon} />}>
          <Text>{current.content}</Text>
        </Marked>
      </Card>
    </Button>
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
