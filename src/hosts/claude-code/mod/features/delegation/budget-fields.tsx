import {
  costNote,
  validateAmount,
} from "../../../../../panel/features/delegation/budget-limits.ts";
import { Box } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Switch } from "../../ui/switch.tsx";
import { view } from "../../ui/view.ts";
import type { NewTaskDraft } from "./new-task-draft.ts";

const LIMITS = [
  { name: "cost", mode: "costMode", label: "Cost limit", unit: "USD" },
  {
    name: "runtime",
    mode: "runtimeMode",
    label: "Runtime limit",
    unit: "mins",
  },
] as const;

const AMOUNT = "new-task:amount:";

/** Commit both limits together. Keep partial amounts like "0." editable. */
export function applyLimits(draft: NewTaskDraft) {
  const { local, host } = view();
  const patch: Partial<NewTaskDraft["values"]> = {};

  for (const { name, mode, label } of LIMITS) {
    const text = local.get<string>(AMOUNT + name);
    const value = text === undefined ? draft.values[name] : Number(text);
    const valid = validateAmount(label, "limited", value);

    if (valid !== true && draft.values[mode] === "limited") {
      host.notify(valid);

      return false;
    }

    if (text !== undefined && valid === true) patch[name] = value;
  }

  local.forget(AMOUNT);
  if (Object.keys(patch).length) draft.update(patch, false);

  return true;
}

/** The most a task may cost and how long it may run. */
export function BudgetFields({ draft }: { draft: NewTaskDraft }) {
  const { local } = view();
  const { values, worker, update, statuses } = draft;

  const note = costNote(
    worker.info,
    statuses.workers === "ready",
    values.costMode,
  );

  return (
    <Box flexDirection="column" gap="sm">
      {LIMITS.map(({ name, mode, label, unit }) => {
        if (name === "cost" && !worker.info?.capabilities.cost_budget) {
          return null;
        }

        const limited = values[mode] === "limited";
        // What the user types, such as "0.", can differ from its number.
        const key = AMOUNT + name;
        const text = local.get(key, String(values[name]));

        const check = (input: string) =>
          validateAmount(label, values[mode], Number(input));

        const error = limited && check(text);

        return (
          <Switch
            help={typeof error === "string" && <Failure>{error}</Failure>}
            id={`delegate-${name}-limit`}
            label={`${label} (${unit})`}
            checked={limited}
            disabled={
              statuses.settings !== "ready" ||
              (name === "cost" && statuses.workers !== "ready")
            }
            onChange={(on) => update({ [mode]: on ? "limited" : "none" })}
          >
            {limited && (
              <Field
                id={`delegate-${name}`}
                placeholder={unit}
                value={text}
                redrawOn={check}
                onInput={(text) => local.hold(key, text)}
              />
            )}
          </Switch>
        );
      })}
      {note && <Help>{note}</Help>}
    </Box>
  );
}
