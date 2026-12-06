import { z } from "zod";

import type { PlanUsageReader } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { ActivityRateLimitWindow } from "../../../../core/shared/providers/activity/types.ts";
import type { PlanUsage } from "../../../../core/shared/providers/plan-usage.ts";

const window = z.object({
  usedPercent: z.number().nonnegative(),
  windowDurationMins: z.number().positive().nullish(),
  resetsAt: z.number().nullish(),
});

const bucket = z.object({
  limitName: z.string().nullish(),
  planType: z.string().nullish(),
  primary: window.nullish(),
  secondary: window.nullish(),
});

const limits = z.object({
  rateLimits: bucket,
  rateLimitsByLimitId: z.record(z.string(), bucket).nullish(),
});

function period(minutes: number | null | undefined) {
  if (!minutes) return undefined;
  if (minutes % 1440 === 0) return minutes / 1440 + "d";
  if (minutes % 60 === 0) return minutes / 60 + "h";

  return minutes + "m";
}

function accountUsage(value: unknown): PlanUsage {
  const data = limits.parse(value);
  const entries = Object.entries(data.rateLimitsByLimitId ?? {});
  if (!entries.length) entries.push(["codex", data.rateLimits]);
  const windows: ActivityRateLimitWindow[] = [];

  for (const [id, group] of entries) {
    for (const name of ["primary", "secondary"] as const) {
      const window = group[name];
      if (!window) continue;
      const length = period(window.windowDurationMins);

      windows.push({
        id: id + "-" + name,
        label: [group.limitName ?? id, length ?? name].join(" "),
        utilization: window.usedPercent / 100,
        durationMinutes: window.windowDurationMins ?? undefined,
        ...(window.resetsAt != null && { resetsAt: window.resetsAt }),
      });
    }
  }

  return {
    provider: "codex",
    refresh_on_reset: true,
    plan: data.rateLimits.planType ?? undefined,
    windows: windows.sort(
      (a, b) =>
        (a.durationMinutes ?? Infinity) - (b.durationMinutes ?? Infinity),
    ),
    read_at: Date.now(),
  };
}

/** The account read is independent of task execution and never starts a model turn. */
export class CodexPlanUsage implements PlanUsageReader {
  private value?: PlanUsage | null;
  private started = -Infinity;
  private pending?: Promise<void>;
  private listeners = new Set<() => void>();
  private scope?: string;

  constructor(
    private read: () => Promise<{ scope: string; limits: unknown }>,
  ) {}

  /** Discard the previous account's windows as soon as the CLI reports a switch. */
  followAccount(scope: string, noPlan: boolean) {
    if (this.scope === scope) return;
    const switched = this.scope !== undefined;
    this.scope = scope;
    if (noPlan) this.value = null;
    else if (switched) this.value = { provider: "codex", windows: [] };
    for (const listener of this.listeners) listener();
  }

  current() {
    const interval = this.needsRetry() ? 30_000 : 5 * 60_000;
    if (Date.now() - this.started >= interval) void this.refreshNow();

    return this.value;
  }

  refreshNow() {
    if (this.pending) return this.pending;
    const wait = this.started + 10_000 - Date.now();
    if (wait > 0 && !this.needsRetry()) return Promise.resolve();

    this.pending = this.refresh(wait);

    return this.pending;
  }

  private needsRetry() {
    return this.value?.stale || this.value?.windows.length === 0;
  }

  private async refresh(wait: number) {
    // Opening the meter during the cooldown shares one retry at the next allowed time.
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.started = Date.now();

    try {
      const { scope, limits } = await this.read();

      if (scope === this.scope && this.value !== null) {
        this.value = accountUsage(limits);
      }
    } catch (error) {
      logError("provider.plan_usage_failed", error, { provider: "codex" });

      if (this.value?.windows.length) {
        this.value = { ...this.value, stale: true };
      } else if (this.value === undefined) {
        this.value = { provider: "codex", windows: [] };
      }
    } finally {
      this.pending = undefined;
      for (const listener of this.listeners) listener();
    }
  }

  watch(listener: () => void) {
    this.listeners.add(listener);
  }
}
