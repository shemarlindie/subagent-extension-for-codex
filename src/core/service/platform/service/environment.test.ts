import assert from "node:assert/strict";

import { test } from "vitest";

import { clearSetting, setting } from "./environment.js";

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
