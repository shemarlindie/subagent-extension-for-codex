import { planWrappedUp } from "../../../../shared/tasks/plan.ts";
import { wrapUpError } from "../../../../shared/tasks/wrap-up.ts";
import { ReportingInputError } from "../../providers/reporting/reporting-input-error.ts";
import type { RunContext } from "../../providers/types.ts";
import type { ActiveTurn } from "./active-turn.ts";

/**
 * Holds the worker's wrap-up on the turn for its reply and checks off the
 * plan. Throws for one that breaks the field rules.
 */
export const wrapUpRecorder =
  (
    a: ActiveTurn,
    planUpdated: RunContext["planUpdated"],
  ): RunContext["wrappedUp"] =>
  (wrapUp) => {
    const problem = wrapUpError(wrapUp);
    if (problem) throw new ReportingInputError(problem);
    (a.task.execution ?? a).wrap_up = wrapUp;
    const update = planWrappedUp(a.task.plan?.steps);
    if (update) planUpdated(update.steps, update.changed);
  };
