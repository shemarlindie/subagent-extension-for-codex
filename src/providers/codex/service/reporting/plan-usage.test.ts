import { expect, it, vi } from "vitest";

import { CodexPlanUsage } from "./plan-usage.ts";

it("keeps distinct account buckets and distinguishes absent windows from zero usage", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      rateLimits: { planType: "pro" },
      rateLimitsByLimitId: {
        other: {
          secondary: {
            usedPercent: 20,
            windowDurationMins: 10080,
            resetsAt: 4321,
          },
        },
        codex: {
          primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: null },
        },
      },
    })
    .mockResolvedValueOnce({ rateLimits: { primary: null } })
    .mockResolvedValueOnce(null);

  const reader = new CodexPlanUsage(read);
  vi.useFakeTimers();

  try {
    await reader.refreshNow();

    expect(reader.current()?.windows).toEqual([
      {
        id: "codex-primary",
        label: "codex 5h",
        durationMinutes: 300,
        utilization: 0,
      },
      {
        id: "other-secondary",
        label: "other 7d",
        durationMinutes: 10080,
        utilization: 0.2,
        resetsAt: 4321,
      },
    ]);

    vi.advanceTimersByTime(10_000);
    await reader.refreshNow();
    expect(reader.current()?.windows).toEqual([]);
    vi.advanceTimersByTime(10_000);
    await reader.refreshNow();
    expect(reader.current()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
