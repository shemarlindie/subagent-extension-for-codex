import type { PlanUsage } from "../../../src/core/shared/providers/plan-usage.ts";

/** The plan usage states the dev host offers. */
export const previewPlanUsageStates = {
  none: "None",
  unavailable: "Quota unavailable",
  stale: "Refresh failed",
  normal: "Normal",
  close: "Getting close",
  limited: "Limit reached",
} as const;

export type PreviewPlanUsageState = keyof typeof previewPlanUsageStates;

const minute = 60;

/** Plan usage as the service reads it, with resets relative to now. */
export function previewPlanUsage(
  state: PreviewPlanUsageState = "normal",
  provider = "claude",
): PlanUsage | undefined {
  const codex = provider === "codex";

  if (state === "none") return undefined;
  if (state === "unavailable") return { provider, windows: [] };

  const now = Math.floor(Date.now() / 1000);
  const level = state === "stale" ? "normal" : state;
  const session = { normal: 0.42, close: 0.86, limited: 1 }[level];

  return {
    plan: "pro",
    ...(state === "stale" && { stale: true }),
    provider,
    ...(codex && { refresh_on_reset: true }),
    windows: [
      {
        id: codex ? "codex-primary" : "five_hour",
        ...(codex && { durationMinutes: 300 }),
        label: codex ? "Codex 5h" : "5-hour window",
        utilization: session,
        resetsAt: state === "stale" ? now - minute : now + 132 * minute,
      },
      {
        id: codex ? "codex-secondary" : "seven_day",
        ...(codex && { durationMinutes: 10080 }),
        label: codex ? "Codex 7d" : "7-day window",
        utilization: level === "normal" ? 0.18 : 0.64,
        resetsAt: now + 5 * 24 * 60 * minute,
      },
    ],
    read_at: Date.now() - 2 * minute * 1000,
  };
}
