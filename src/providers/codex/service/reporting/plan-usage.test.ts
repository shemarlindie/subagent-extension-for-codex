import { expect, it, onTestFinished, vi } from "vitest";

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
    .mockResolvedValueOnce({ rateLimits: { primary: null } });

  const reader = new CodexPlanUsage(async () => ({
    scope: "a",
    limits: await read(),
  }));

  reader.followAccount("a", false);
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
  } finally {
    vi.useRealTimers();
  }
});

it("retries a first failure and keeps the last successful quota and time until recovery", async () => {
  vi.useFakeTimers({ now: 0 });

  onTestFinished(() => {
    vi.useRealTimers();
  });

  const reading = (usedPercent: number) => ({
    scope: "a",
    limits: { rateLimits: { primary: { usedPercent } } },
  });

  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(reading(0))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(reading(25));

  const reader = new CodexPlanUsage(read);
  reader.followAccount("a", false);
  await reader.refreshNow();
  expect(reader.current()).toEqual({ provider: "codex", windows: [] });

  vi.advanceTimersByTime(9_999);
  await reader.refreshNow();
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await Promise.all([reader.refreshNow(), reader.refreshNow()]);
  const success = reader.current();

  expect(success).toMatchObject({
    read_at: 10_000,
    windows: [{ utilization: 0 }],
  });

  vi.advanceTimersByTime(300_000);
  reader.current();
  await reader.refreshNow();
  expect(reader.current()).toEqual({ ...success, stale: true });

  vi.advanceTimersByTime(10_000);
  await reader.refreshNow();

  expect(reader.current()).toMatchObject({
    read_at: 320_000,
    windows: [{ utilization: 0.25 }],
  });

  expect(reader.current()?.stale).toBeUndefined();
});

it("drops old windows and in-flight quota when discovery observes an account switch", async () => {
  vi.useFakeTimers();

  onTestFinished(() => {
    vi.useRealTimers();
  });

  const a = {
    scope: "a",
    limits: { rateLimits: { primary: { usedPercent: 85 } } },
  };

  const delayed = Promise.withResolvers<typeof a>();

  const read = vi
    .fn()
    .mockResolvedValueOnce(a)
    .mockReturnValueOnce(delayed.promise)
    .mockRejectedValueOnce(new Error("offline"));

  const reader = new CodexPlanUsage(read);
  reader.followAccount("a", false);
  await reader.refreshNow();
  vi.advanceTimersByTime(10_000);
  const pending = reader.refreshNow();
  reader.followAccount("b", false);
  expect(reader.current()).toEqual({ provider: "codex", windows: [] });
  delayed.resolve(a);
  await pending;
  expect(reader.current()).toEqual({ provider: "codex", windows: [] });
  reader.followAccount("apiKey", true);
  vi.advanceTimersByTime(10_000);
  await reader.refreshNow();
  expect(reader.current()).toBeNull();
});
