import type { PlanUsage } from "../../../../../core/shared/providers/plan-usage.ts";
import {
  nextReset,
  percent,
  planUsageMeter,
  quotaUnavailable,
} from "../../../../../panel/features/providers/plan-usage.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Empty, Help } from "../../ui/feedback.tsx";
import { Level, levelParts } from "../../ui/level.tsx";
import { Meter } from "../../ui/meter.tsx";
import { liveTime, redrawAt, view } from "../../ui/view.ts";

const REFRESHING = "plan-usage:refreshing";

/** The account's usage, once the service has read it. */
function readUsage() {
  const { planUsage, host } = view().state;
  if (!planUsage) return;

  return {
    planUsage,
    meter: planUsageMeter(planUsage, liveTime(), host),
  };
}

/** Reads usage again, which the service limits to every 10 seconds. */
function refresh({ provider }: PlanUsage) {
  const { controller, local } = view();
  if (local.get(REFRESHING, false)) return;
  local.hold("usage-error", undefined);
  local.set(REFRESHING, true);

  return controller
    .tool("app_refresh_plan_usage", { provider })
    .catch((error: unknown) => local.hold("usage-error", errorMessage(error)))
    .finally(() => local.set(REFRESHING, false));
}

type Meter = NonNullable<NonNullable<ReturnType<typeof readUsage>>["meter"]>;

/** When usage was read, or that it is being read again. */
function readStatus({ readStatus: status, lastRead }: Meter) {
  if (view().local.get(REFRESHING, false)) return "refreshing…";

  return `${status}${lastRead ? `. Last read ${lastRead}` : ""}`;
}

/** Every limit the plan reports. */
function UsageWindows({ meter }: { meter: Meter }) {
  const { windows, warn, reset } = meter;

  return (
    <Box flexDirection="column" gap="sm">
      {windows.map((window) => (
        <Level
          label={window.label}
          value={window.utilization}
          valueText={[`${percent(window)}%`, reset(window)]
            .filter(Boolean)
            .join(", ")}
          warning={warn(window)}
        />
      ))}
    </Box>
  );
}

/**
 * The Codex plan's most-used limit, which opens Plan usage. Claude Code shows
 * the user's Claude plan itself, so the service sends this host only Codex.
 */
export function PlanMeter({ onOpen }: { onOpen: () => unknown }) {
  const { planUsage, host } = view().state;
  if (planUsage?.provider !== "codex") return null;
  const now = Date.now();
  const next = nextReset(planUsage, now);
  if (next) redrawAt(next);
  const meter = planUsageMeter(planUsage, now, host);

  const figure = meter
    ? [`${percent(meter.top)}% used`, meter.reset(meter.top)]
        .filter(Boolean)
        .join(" · ")
    : quotaUnavailable(planUsage);

  return (
    <Meter
      id="plan-meter"
      label="Codex plan"
      detail={figure}
      alt={figure}
      parts={levelParts(meter?.top.utilization ?? 0, meter?.warn(meter.top))}
      onPress={onOpen}
    />
  );
}

/** Every limit the plan reports, on a page of its own. */
export function PlanUsagePage({ onBack }: { onBack: () => unknown }) {
  const { local, state } = view();
  const usage = readUsage();
  const refreshing = local.get(REFRESHING, false);

  return (
    <Page
      title="Plan usage"
      subtitle={
        usage &&
        [
          usage.planUsage.provider &&
            providerName(usage.planUsage.provider, state.workers),
          usage.meter?.plan,
        ]
          .filter(Boolean)
          .join(" · ")
      }
      backLabel="Back"
      onBack={onBack}
      actions={
        usage && (
          <Action
            id="plan-usage-refresh"
            label={refreshing ? "Refreshing…" : "Refresh"}
            icon="refresh"
            quiet
            disabled={refreshing || state.busy || !state.connected}
            onPress={() => refresh(usage.planUsage)}
          />
        )
      }
    >
      {local.get<string>("usage-error") && (
        <Help>{local.get<string>("usage-error")}</Help>
      )}
      {!usage && <Empty>Plan usage appears after a worker reports it.</Empty>}
      {usage && !usage.meter && (
        <Help>{quotaUnavailable(usage.planUsage)}</Help>
      )}
      {usage?.meter && (
        <Box flexDirection="column" gap="md">
          <Help>{`Most used · ${usage.meter.top.label} · ${percent(usage.meter.top)}%`}</Help>
          <UsageWindows meter={usage.meter} />
          <Help>{readStatus(usage.meter)}</Help>
        </Box>
      )}
    </Page>
  );
}
