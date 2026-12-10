import {
  percent,
  planUsageMeter,
  quotaUnavailable,
} from "../../../../../panel/features/providers/plan-usage.ts";
import { Box, Button, Progress, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";

const OPEN = "plan-usage:open";
const REFRESHING = "plan-usage:refreshing";

/** The account's usage, when Settings shows it and the service has read it. */
function shownUsage() {
  const { planUsage, panelSettings, host } = view().state;
  if (!panelSettings.plan_usage_meter || !planUsage) return;

  return { planUsage, meter: planUsageMeter(planUsage, Date.now(), host) };
}

/** The most-used limit's percentage, which opens every limit. */
export function PlanUsageButton() {
  const { controller, local } = view();
  const shown = shownUsage();
  if (!shown) return null;
  const { planUsage, meter } = shown;
  if (!meter) return <Text dimColor>{quotaUnavailable(planUsage)}</Text>;
  const { top, label, warn } = meter;
  const text = `${percent(top)}% ${label}`;

  // Opening reads again, which the service limits to every 10 seconds.
  const toggle = () => {
    local.toggle(OPEN);
    if (!local.get(OPEN, false) || local.get(REFRESHING, false)) return;
    local.set(REFRESHING, true);

    void controller
      .tool("app_refresh_plan_usage", { provider: planUsage.provider })
      .catch(() => undefined)
      .then(() => local.set(REFRESHING, false));
  };

  return (
    <Button key="plan-usage" label={text} plain onPress={toggle}>
      <Text {...(warn(top) ? { color: "warning" } : { dimColor: true })}>
        {text}
      </Text>
    </Button>
  );
}

/** Every limit the plan reports, below the header while open. */
export function PlanUsageDetails() {
  const { local } = view();
  const meter = shownUsage()?.meter;
  if (!meter || !local.get(OPEN, false)) return null;
  const { plan, readStatus, lastRead, windows, warn, reset } = meter;

  return (
    <Box flexDirection="column" paddingLeft={2}>
      <Text dimColor>
        {plan} usage ·{" "}
        {local.get(REFRESHING, false) ? "refreshing…" : readStatus}
        {lastRead ? `. Last read ${lastRead}` : ""}
      </Text>
      {windows.map((window) => (
        <Progress
          label={window.label}
          value={Math.min(window.utilization, 1)}
          max={1}
          valueText={[`${percent(window)}%`, reset(window)]
            .filter(Boolean)
            .join(", ")}
          {...(warn(window) ? { color: "warning" } : {})}
        />
      ))}
    </Box>
  );
}
