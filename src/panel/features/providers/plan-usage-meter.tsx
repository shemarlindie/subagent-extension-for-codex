import { useEffect, useState } from "react";

import type { ActivityRateLimitWindow } from "../../../core/shared/providers/activity/types.ts";
import type { PlanUsage } from "../../../core/shared/providers/plan-usage.ts";
import { titleCase } from "../../../core/shared/text.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { Infotip } from "../../shared/components/infotip.tsx";
import { LOADING_SKELETON_CONFIG } from "../../shared/components/loading-skeleton/loading-skeleton-config.ts";
import { useLoadingSkeletonDelay } from "../../shared/components/loading-skeleton/loading-skeleton.tsx";
import { ProgressBar } from "../../shared/components/progress-bar/progress-bar.tsx";
import { formatUserDateTime } from "../../shared/utils/user-date-time.ts";
import {
  elapsedShare,
  formatPlanTime,
  formatTimeLeft,
  nextReset,
  percent,
  planUsageState,
  WARNING_SHARE,
  windowMeterLabel,
} from "./plan-usage.ts";

/**
 * The current time, taken again when a read arrives, when a window resets and,
 * with `everyMinute`, each minute for a countdown.
 */
function useResetClock(usage?: PlanUsage, everyMinute = false) {
  const controller = useController();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => setNow(Date.now()), [usage]);

  useEffect(() => {
    if (!everyMinute) return;

    const timer = setInterval(() => setNow(Date.now()), 60_000);

    return () => clearInterval(timer);
  }, [everyMinute]);

  // Runs again after each reset, so it waits for the one after.
  useEffect(() => {
    const next = nextReset(usage, now);
    if (next === undefined) return;

    const timer = setTimeout(() => {
      setNow(Date.now());

      if (usage?.refresh_on_reset) {
        void controller
          .tool("app_refresh_plan_usage", { provider: usage.provider })
          .catch(() => undefined);
      }
    }, next - Date.now());

    return () => clearTimeout(timer);
  }, [usage, now, controller]);

  return now;
}

/**
 * How much of the plan's usage limits the account has used, as the most-used
 * window's percentage over its short name, or over the time until it resets
 * once used up. Its note lists every reported window.
 */
export function PlanUsageMeter() {
  const { planUsage, host, panelSettings } = useSnapshot([
    "planUsage",
    "host",
    "panelSettings",
  ]);

  const controller = useController();

  // A used-up window counts down to its reset.
  const now = useResetClock(
    planUsage,
    planUsage?.windows.some((window) => window.utilization >= 1),
  );

  const [refreshing, setRefreshing] = useState(false);
  // A read that ends quickly shows no change, as loading placeholders do.
  const showRefreshing = useLoadingSkeletonDelay(refreshing);

  if (!panelSettings.plan_usage_meter || !planUsage) {
    return null;
  }

  // Opening the meter and retrying share the service’s 10-second throttle.
  const refresh = () => {
    if (refreshing) return;

    setRefreshing(true);
    const started = Date.now();

    void controller
      .tool("app_refresh_plan_usage", { provider: planUsage.provider })
      .catch(() => undefined)
      .then(() => {
        const { delay, minimumVisible } = LOADING_SKELETON_CONFIG;
        const elapsed = Date.now() - started;

        // Once shown, "refreshing" stays long enough to read.
        const hold =
          elapsed > delay ? Math.max(delay + minimumVisible - elapsed, 0) : 0;

        setTimeout(() => setRefreshing(false), hold);
      });
  };

  if (!planUsage.windows.length || planUsage.read_at === undefined) {
    return (
      <button
        type="button"
        id="plan-usage"
        className="text-button plan-usage-meter"
        aria-label={`Quota unavailable. Retry ${planUsage.provider ?? "account"} quota`}
        aria-busy={refreshing}
        onClick={refresh}
      >
        <span>Quota unavailable</span>
        <span className="plan-usage-meter-label">
          {showRefreshing ? "Refreshing…" : "Retry"}
        </span>
      </button>
    );
  }

  const { windows, top } = planUsageState(planUsage, now);
  const time = (at: number) => formatPlanTime(at, now, host).toLowerCase();

  const measuredAt = planUsage.stale ? planUsage.read_at : now;

  const warn = (window: ActivityRateLimitWindow) =>
    (!planUsage.stale && window.utilization >= WARNING_SHARE) || undefined;

  const readStatus = planUsage.stale
    ? "refresh failed"
    : `updated ${time(planUsage.read_at)}`;

  const reset = (window: ActivityRateLimitWindow) =>
    window.resetsAt === undefined
      ? undefined
      : `${window.resetsAt * 1000 <= now ? "reset was due" : "resets"} ${time(window.resetsAt * 1000)}`;

  const label =
    top.utilization >= 1 &&
    top.resetsAt !== undefined &&
    top.resetsAt * 1000 > now
      ? `in ${formatTimeLeft(top.resetsAt * 1000 - now)}`
      : windowMeterLabel(top.id, top.durationMinutes);

  const plan = [
    planUsage.provider && titleCase(planUsage.provider),
    planUsage.plan && titleCase(planUsage.plan),
    "plan",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Infotip
      onOpenChange={(open) => open && refresh()}
      triggerLabel={[
        `Plan usage: ${percent(top)}% ${top.label.toLowerCase()}`,
        planUsage.stale && "last known usage",
        reset(top),
      ]
        .filter(Boolean)
        .join(", ")}
      label={
        <>
          <span className="plan-usage-tooltip-title">
            <strong>{plan} usage</strong>
            <span className="muted">
              {" · "}
              {showRefreshing ? "refreshing…" : readStatus}
              {planUsage.stale && (
                <>
                  <br />
                  Last read{" "}
                  {formatUserDateTime(
                    new Date(planUsage.read_at).toISOString(),
                    host,
                    { second: undefined, timeZoneName: undefined },
                  )}
                </>
              )}
            </span>
          </span>
          <span className="plan-usage-tooltip-rows">
            {windows.map((window) => (
              <span key={window.id} data-warning={warn(window)}>
                <span>{percent(window)}%</span>
                <span>
                  {window.label.toLowerCase()}
                  {window.resetsAt !== undefined && (
                    <span className="muted">, {reset(window)}</span>
                  )}
                </span>
                <ProgressBar
                  value={window.utilization}
                  marker={elapsedShare(window, measuredAt)}
                />
              </span>
            ))}
          </span>
        </>
      }
    >
      <button
        type="button"
        id="plan-usage"
        className="text-button plan-usage-meter"
        data-warning={warn(top)}
      >
        {/* The trigger's accessible name already says this. */}
        <span aria-hidden="true" data-long={percent(top) >= 100 || undefined}>
          {percent(top)}%
        </span>
        <span aria-hidden="true" className="plan-usage-meter-label">
          {planUsage.stale ? "last read" : label}
        </span>
      </button>
    </Infotip>
  );
}
