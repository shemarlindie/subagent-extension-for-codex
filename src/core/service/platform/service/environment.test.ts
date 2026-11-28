import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test, vi } from "vitest";

import { clearSetting, dataDirectory, setting } from "./environment.js";

test("the default data directory keeps an install that has only the legacy one", async () => {
  const home = await mkdtemp(join(tmpdir(), "subagent-platform-home-"));
  vi.stubEnv("HOME", home);
  const shared = join(home, ".local", "share");
  const current = join(shared, "subagent-platform");
  const legacy = join(shared, "subagent-extension-for-codex");

  try {
    assert.equal(dataDirectory({}), current);

    await mkdir(legacy, { recursive: true });
    assert.equal(dataDirectory({}), legacy);

    await mkdir(current);
    assert.equal(dataDirectory({}), current);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("settings read the current name, fall back to the legacy name, and prefer the current one", () => {
  const current = { SUBAGENT_PLATFORM_TOKEN: "current" };
  const legacy = { SUBAGENT_EXTENSION_FOR_CODEX_TOKEN: "legacy" };

  assert.equal(setting("TOKEN", current), "current");
  assert.equal(setting("TOKEN", legacy), "legacy");
  assert.equal(setting("TOKEN", { ...legacy, ...current }), "current");
  assert.equal(setting("TOKEN", {}), undefined);

  const both: NodeJS.ProcessEnv = { ...legacy, ...current };
  clearSetting("TOKEN", both);
  assert.deepEqual(both, {});
});
