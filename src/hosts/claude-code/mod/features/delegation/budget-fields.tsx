import { costNote } from "../../../../../panel/features/delegation/budget-limits.ts";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { view } from "../../ui/view.ts";
import type { DelegateFieldProps } from "./delegate-form.tsx";

const LIMITS = [
  { name: "cost", mode: "costMode", label: "Cost limit", unit: "USD" },
  {
    name: "runtime",
    mode: "runtimeMode",
    label: "Runtime limit",
    unit: "mins",
  },
] as const;

/** The most a task may cost and how long it may run. */
export function BudgetFields({ dialog, draft }: DelegateFieldProps) {
  const { local } = view();
  const { values, worker, update } = draft;
  const { statuses } = dialog;

  const note = costNote(
    worker.info,
    statuses.workers === "ready",
    values.costMode,
  );

  return (
    <Box flexDirection="column">
      {LIMITS.map(({ name, mode, label, unit }) => {
        const limited = values[mode] === "limited";
        // What the user types, such as "0.", can differ from its number.
        const key = `dialog:amount:${name}`;

        return (
          <Box flexDirection="column">
            <Toggle
              id={`delegate-${name}-limit`}
              label={label}
              checked={limited}
              disabled={
                statuses.settings !== "ready" ||
                (name === "cost" && statuses.workers !== "ready")
              }
              onChange={(on) => update({ [mode]: on ? "limited" : "none" })}
            />
            {limited && (
              <Box paddingLeft={4}>
                <Field
                  id={`delegate-${name}`}
                  label={unit}
                  value={local.get(key, String(values[name]))}
                  onInput={(text) => {
                    local.hold(key, text);
                    const amount = Number(text);
                    const valid = text.trim() && Number.isFinite(amount);
                    update({ [name]: valid ? amount : "" });
                  }}
                />
              </Box>
            )}
          </Box>
        );
      })}
      {note && <Help>{note}</Help>}
    </Box>
  );
}
