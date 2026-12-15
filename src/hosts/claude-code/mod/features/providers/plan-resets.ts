import type { Controller } from "../../../../../panel/app/state/controller.ts";
import { nextReset } from "../../../../../panel/features/providers/plan-usage.ts";

/** Reads plan usage again each time one of its limits resets. */
export function refreshOnReset(controller: Controller) {
  let usage = controller.getSnapshot().planUsage;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    clearTimeout(timer);
    if (!usage?.refresh_on_reset) return;
    const { provider } = usage;
    const now = Date.now();
    const next = nextReset(usage, now);
    if (next === undefined) return;

    timer = setTimeout(() => {
      void controller
        .tool("app_refresh_plan_usage", { provider })
        .catch(() => undefined);

      schedule();
    }, next - now);
  };

  schedule();

  controller.subscribe(() => {
    const { planUsage } = controller.getSnapshot();
    if (planUsage === usage) return;
    usage = planUsage;
    schedule();
  });
}
