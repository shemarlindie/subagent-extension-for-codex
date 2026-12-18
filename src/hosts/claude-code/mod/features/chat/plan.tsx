import type { PlanStep } from "../../../../../core/shared/tasks/plan-contract.ts";
import {
  currentPlanStep,
  planProgress,
  type TaskPlan,
} from "../../../../../core/shared/tasks/plan.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import type { BarPart } from "../../ui/bar.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { Meter } from "../../ui/meter.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { showPage, taskHeading } from "../inspector/navigation.ts";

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

const TONES: Record<PlanStep["status"], BarPart["tone"]> = {
  completed: "done",
  in_progress: "current",
  pending: "later",
};

/** Thinner segments than this stop reading as steps, so the bar fills instead. */
const MAX_SEGMENTS = 12;

/** One part per step, or a filling bar for a long plan. */
function stepParts(steps: PlanStep[], working: boolean): BarPart[] {
  if (steps.length <= MAX_SEGMENTS) {
    return steps.map(({ status }) => ({
      size: 1,
      tone: TONES[status],
      pulse: working && status === "in_progress",
    }));
  }

  const count = (status: PlanStep["status"]) =>
    steps.filter((step) => step.status === status).length;

  return [
    { size: count("completed"), tone: "done" },
    { size: count("in_progress"), tone: "current", pulse: working },
    { size: count("pending"), tone: "later" },
  ];
}

type CurrentStepProps = {
  plan: TaskPlan;
  /** The worker is running, so the current step pulses. */
  working: boolean;
};

/** Where the plan stands, with a row that opens the full plan. */
export function CurrentStep({ plan, working }: CurrentStepProps) {
  const { steps, stale } = plan;
  const { done, total } = planProgress(steps);
  const current = stale ? undefined : currentPlanStep(steps);
  const finished = done === total;
  const count = current?.number ?? done;

  let label = "Current step";
  let alt = `Step ${count} of ${total}, ${working ? "working" : "waiting"}`;

  if (stale) {
    label = "Previous plan";
    alt = `Previous plan, ${done} of ${total} done`;
  } else if (finished) {
    label = "All steps done";
    alt = label;
  }

  const text = stale
    ? undefined
    : (current ?? steps.find((step) => step.status === "pending"))?.content;

  return (
    <Meter
      id="plan"
      label={label}
      detail={`${count} of ${total}`}
      alt={alt}
      parts={stepParts(steps, working && !stale)}
      gaps={total <= MAX_SEGMENTS}
      onPress={openPlan}
    >
      {text && <Text>{text}</Text>}
    </Meter>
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
