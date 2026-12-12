import type { BudgetRaise } from "../../../../../core/shared/tasks/model.ts";
import { Notice } from "../../../../shared/components/notice/notice.tsx";
import { limitDetail, limitTitle } from "../budget-limit.ts";
import { BudgetRaiseFields } from "../budget-raise-fields.tsx";
import { formatCost, type SpentBudget } from "../chat-model.ts";

type BudgetLimitNoticeProps = {
  taskId: string;
  spent: SpentBudget;
  value: BudgetRaise;
  onChange: (value: BudgetRaise) => void;
  onApply: (value: BudgetRaise) => Promise<string | undefined>;
};

/** Shows the reached limits in the conversation, next to the failed turn. */
export function BudgetLimitNotice({
  taskId,
  spent,
  value,
  onChange,
  onApply,
}: BudgetLimitNoticeProps) {
  const { cost, runtime } = spent;
  const fields: ("cost" | "runtime")[] = [];
  if (cost) fields.push("cost");
  if (runtime) fields.push("runtime");

  const usage = [
    cost && `${formatCost(cost.used)} of ${formatCost(cost.allowed)} used`,
    runtime &&
      `${Math.round(runtime.usedMinutes)} of ${runtime.allowedMinutes} mins used`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Notice
      data-chat-item={`budget-limit-${taskId}`}
      tone="warning"
      icon={cost ? "alert-triangle" : "timer-off"}
      heading={<span role="status">{limitTitle(spent)}</span>}
      message={limitDetail(spent)}
      metadata={usage}
    >
      <BudgetRaiseFields
        key={taskId}
        fields={fields}
        spent={spent}
        value={value}
        onChange={onChange}
        onApply={onApply}
      />
    </Notice>
  );
}
