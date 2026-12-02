import { readFile, writeFile } from "node:fs/promises";

import { expect, it, vi } from "vitest";

import { finished, setupCodex } from "./task-start-test-harness.ts";

it("runs an explicit model after readiness expires during a catalog outage", async () => {
  const { c, store, provider, mode, input } = await setupCodex();
  await writeFile(mode, "catalog outage");
  expect((await provider.readiness()).ready).toBe(true);
  const now = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => now() + 31_000);

  const task = await c.start("alice", input);

  expect(await finished(store, task.id)).toMatchObject({ status: "completed" });
  const calls = await readFile(mode + ".calls", "utf8");
  expect(calls).not.toContain("model/list");
  // A new task can recover immediately after a cached sign-in failure.
  await writeFile(mode, "signed-out");
  expect((await provider.readiness({ refresh: true })).ready).toBe(false);
  await writeFile(mode, "ready");

  const inherited = await c.start("alice", { ...input, model: "default" });

  expect(await finished(store, inherited.id)).toMatchObject({
    status: "completed",
    provider_options: { codex: { effective: { model: "first" } } },
  });
});
