import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test, vi } from "vitest";

import { setting } from "./environment.ts";

/** The data directory lookup of a newly started process. */
async function startProcess() {
  vi.resetModules();
  const { dataDirectory } = await import("./environment.ts");

  return () => dataDirectory({});
}

test("the default data directory keeps an install that has only the legacy one", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "subagent-platform-home-"));
  t.onTestFinished(() => rm(home, { recursive: true, force: true }));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const shared = join(home, ".local", "share");
  const current = join(shared, "subagent-platform");
  const legacy = join(shared, "subagent-extension-for-codex");

  assert.equal((await startProcess())(), current);

  await mkdir(legacy, { recursive: true });
  const running = await startProcess();
  assert.equal(running(), legacy);

  // A running process keeps its directory when the new one appears.
  await mkdir(current);
  assert.equal(running(), legacy);
  assert.equal((await startProcess())(), current);
});

test("settings read the current name, fall back to the legacy name, and prefer the current one", () => {
  const current = { SUBAGENT_PLATFORM_TOKEN: "current" };
  const legacy = { SUBAGENT_EXTENSION_FOR_CODEX_TOKEN: "legacy" };

  assert.equal(setting("TOKEN", current), "current");
  assert.equal(setting("TOKEN", legacy), "legacy");
  assert.equal(setting("TOKEN", { ...legacy, ...current }), "current");
});
