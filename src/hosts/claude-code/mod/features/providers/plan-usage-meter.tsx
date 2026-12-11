import {
  percent,
  planUsageMeter,
  quotaUnavailable,
} from "../../../../../panel/features/providers/plan-usage.ts";
import { Box, Button, Progress, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Popover, popoverToggle } from "../../ui/popover.tsx";
import { openPopover, view } from "../../ui/view.ts";

const ID = "plan-usage";
const WIDTH = 38;
const REFRESHING = "plan-usage:refreshing";

/** The account's usage, when Settings shows it and the service has read it. */
function shownUsage() {
  const { planUsage, panelSettings, host } = view().state;
  if (!panelSettings.plan_usage_meter || !planUsage) return;

  return { planUsage, meter: planUsageMeter(planUsage, Date.now(), host) };
}

/** The most-used limit's percentage, which opens every limit. */
export function PlanUsageMeter() {
  const { controller, local } = view();
  const shown = shownUsage();
  if (!shown) return null;
  const { planUsage, meter } = shown;
  if (!meter) return <Help>{quotaUnavailable(planUsage)}</Help>;
  const { top, label, warn } = meter;
  const text = `${percent(top)}%`;
  const toggle = popoverToggle(ID);

  // Opening reads again, which the service limits to every 10 seconds.
  const open = () => {
    toggle();
    if (!openPopover() || local.get(REFRESHING, false)) return;
    local.set(REFRESHING, true);

    void controller
      .tool("app_refresh_plan_usage", { provider: planUsage.provider })
      .catch(() => undefined)
      .then(() => local.set(REFRESHING, false));
  };

  return (
    <Popover
      id={ID}
      width={WIDTH}
      align="left"
      trigger={
        <Button
          key="plan-usage"
          label={`${text} ${label}`}
          plain
          onPress={open}
        >
          <Text
            size="footnote"
            tabular
            {...(warn(top) ? { color: "warning" } : { dimColor: true })}
          >
            {text} used
          </Text>
        </Button>
      }
      content={() => <UsageWindows meter={meter} />}
    />
  );
}

type UsageWindowsProps = {
  meter: NonNullable<NonNullable<ReturnType<typeof shownUsage>>["meter"]>;
};

/** Every limit the plan reports. */
function UsageWindows({ meter }: UsageWindowsProps) {
  const { plan, readStatus, lastRead, windows, warn, reset } = meter;

  const status = view().local.get(REFRESHING, false)
    ? "refreshing…"
    : readStatus;

  return (
    <Box flexDirection="column" gap="sm" paddingX="sm" paddingY="xs">
      <Box flexDirection="column">
        <Text weight="semibold">{plan} usage</Text>
        <Help>
          {status}
          {lastRead ? `. Last read ${lastRead}` : ""}
        </Help>
      </Box>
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
