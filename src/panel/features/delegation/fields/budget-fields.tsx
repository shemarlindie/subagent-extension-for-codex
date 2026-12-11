import { memo } from "react";
import {
  Controller,
  useFormState,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";

import type { Worker } from "../../../app/state/types.ts";
import { AsyncControl } from "../../../shared/forms/async-control.tsx";
import { FormSwitch } from "../../../shared/forms/form-switch.tsx";
import {
  costNote,
  validateAmount,
  validateCostMode,
} from "../budget-limits.ts";
import type { DelegateValues } from "../delegate-values.ts";

interface BudgetFieldsProps {
  form: UseFormReturn<DelegateValues>;
  provider?: Worker;
  settingsReady?: boolean;
  workersReady?: boolean;
  settingsLoading?: boolean;
}

export const BudgetFields = memo(function BudgetFields({
  form: { register, control },
  provider,
  settingsReady = true,
  workersReady = true,
  settingsLoading = false,
}: BudgetFieldsProps) {
  const { errors } = useFormState({
    control,
    name: ["costMode", "runtime", "cost"],
  });

  const [mode, runtimeMode, cost, runtime] = useWatch({
    control,
    name: ["costMode", "runtimeMode", "cost", "runtime"],
  });

  const budgets = [
    {
      name: "cost",
      unit: "USD",
      label: "Cost limit",
      title: "Cost budget",
      amount: cost,
      mode,
    },
    {
      name: "runtime",
      unit: "mins",
      label: "Runtime limit",
      title: "Runtime limit",
      amount: runtime,
      mode: runtimeMode,
    },
  ] as const;

  return (
    <div className="task-budget-fields" role="group" aria-label="Task limits">
      {budgets.map(({ name, unit, label, title, amount, mode }) => {
        const isCost = name === "cost";
        const disabled = !settingsReady || (isCost && !workersReady);
        const limited = mode === "limited";
        const limitId = `${name}-mode`;
        const labelId = `${limitId}-label`;
        const describedBy = isCost ? "cost-note budget-error" : "budget-error";

        return (
          <div className="setting-row setting-row-inline" key={name}>
            <span id={labelId} className="setting-label">
              {label}
            </span>
            <div className="setting-control">
              <span className="setting-amount" data-off={!limited || undefined}>
                <AsyncControl
                  loading={settingsLoading && amount === "" && mode !== "none"}
                  label={`Loading ${title.toLowerCase()} defaults`}
                >
                  <input
                    id={name}
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    disabled={!limited || disabled}
                    required={limited}
                    aria-label={`${label} (${unit})`}
                    aria-describedby={describedBy}
                    {...register(name, {
                      valueAsNumber: true,
                      validate: (value) => validateAmount(title, mode, value),
                    })}
                  />
                </AsyncControl>
                <span className="setting-unit">{unit}</span>
              </span>
              <Controller
                control={control}
                name={`${name}Mode`}
                rules={
                  isCost
                    ? {
                        validate: (value) => validateCostMode(value, provider),
                      }
                    : undefined
                }
                render={({ field }) => (
                  <FormSwitch
                    id={limitId}
                    labelId={labelId}
                    checked={field.value === "limited"}
                    onCheckedChange={(checked) =>
                      field.onChange(checked ? "limited" : "none")
                    }
                    onBlur={field.onBlur}
                    describedBy={describedBy}
                    disabled={disabled}
                    loading={settingsLoading && !field.value}
                  />
                )}
              />
            </div>
          </div>
        );
      })}
      <p id="cost-note" className="help">
        {costNote(provider, workersReady, mode)}
      </p>
      <div id="budget-error" className="form-error" role="alert">
        {errors.costMode?.message ??
          errors.runtime?.message ??
          errors.cost?.message}
      </div>
    </div>
  );
});
