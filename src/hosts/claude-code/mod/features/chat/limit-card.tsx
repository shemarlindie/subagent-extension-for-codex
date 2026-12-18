import type { BudgetRaise } from "../../../../../core/shared/tasks/model.ts";
import {
  limitDetail,
  limitTitle,
} from "../../../../../panel/features/tasks/chat/budget-limit.ts";
import {
  formatCost,
  type SpentBudget,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { ActionCard } from "../../ui/action-card.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { view } from "../../ui/view.ts";

type LimitProps = {
  task: Task;
  kind: "cost" | "runtime";
  /** The limit the task reached. */
  allowed: number;
};

/** Raises or removes one reached limit. */
function Limit({ task, kind, allowed }: LimitProps) {
  const { controller, local, state } = view();
  const key = `budget:${task.id}:${kind}`;
  const text = local.get(key, String(allowed));
  const errorKey = `${key}:error`;
  const error = local.get<string>(errorKey);
  const cost = kind === "cost";

  const apply = async (limit: number | null) => {
    if (controller.getSnapshot().busy) return;

    if (limit !== null && !(Number.isFinite(limit) && limit > allowed)) {
      local.set(
        errorKey,
        `Enter a limit higher than ${cost ? formatCost(allowed) : `${allowed} mins`}.`,
      );

      return;
    }

    const raise: BudgetRaise = cost
      ? { max_cost_usd: limit }
      : { max_runtime_minutes: limit };

    const failure = await controller.taskActions.applyBudget(task, raise);
    local.set(errorKey, failure);
    if (failure) return;
    local.clear(key);
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Labeled label={cost ? "Cost limit, $" : "Runtime limit, mins"}>
        <Field
          id={key}
          placeholder={String(allowed)}
          value={text}
          onInput={(value) => local.hold(key, value)}
          onSubmit={(value) => apply(Number(value))}
        />
      </Labeled>
      {error && <Failure>{error}</Failure>}
      <Actions>
        <Action
          id={`${key}-remove`}
          label="Remove limit"
          disabled={state.busy}
          onPress={() => apply(null)}
        />
        <Action
          id={`${key}-apply`}
          label="Raise limit"
          primary
          disabled={state.busy}
          onPress={() => apply(Number(local.get(key, text)))}
        />
      </Actions>
    </Box>
  );
}

type LimitCardProps = {
  task: Task;
  spent: SpentBudget;
  /** Shows the card's own heading. Under a tab, the tab names the card. */
  titled: boolean;
};

/**
 * The limits a task reached, with controls to raise them. Only the user can
 * raise a limit. Claude Code then continues the task.
 */
export function LimitCard({ task, spent, titled }: LimitCardProps) {
  const { cost, runtime } = spent;
  const detail = limitDetail(spent) ?? undefined;

  const used = [
    cost && `${formatCost(cost.used)} of ${formatCost(cost.allowed)}`,
    runtime &&
      `${Math.round(runtime.usedMinutes)} of ${runtime.allowedMinutes} mins`,
  ].filter(Boolean);

  return (
    <ActionCard
      blocking
      {...(titled ? { title: limitTitle(spent) } : { lead: detail })}
      detail={used.join(" · ")}
    >
      {titled && detail && <Text>{detail}</Text>}
      {cost && <Limit task={task} kind="cost" allowed={cost.allowed} />}
      {runtime && (
        <Limit task={task} kind="runtime" allowed={runtime.allowedMinutes} />
      )}
      <Help>Then ask Claude Code to continue.</Help>
    </ActionCard>
  );
}
