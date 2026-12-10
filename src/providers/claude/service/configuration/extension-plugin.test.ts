import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test } from "vitest";

import { extensionPluginOff } from "./extension-plugin.ts";

test("the extension's plugin is off for every marketplace the settings files enable it from", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "extension-plugin-"));
  t.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const config = join(root, "config");
  const workspace = join(root, "workspace");
  await mkdir(config);
  await mkdir(join(workspace, ".claude"), { recursive: true });

  const settings = (enabledPlugins: Record<string, boolean>) =>
    JSON.stringify({ enabledPlugins });

  await writeFile(
    join(config, "settings.json"),
    settings({
      "subagent-platform@shemarlindie": true,
      "other@shemarlindie": true,
    }),
  );

  await writeFile(join(workspace, ".claude", "settings.json"), "{ not json");

  await writeFile(
    join(workspace, ".claude", "settings.local.json"),
    settings({ "subagent-platform@local-dev": true }),
  );

  assert.deepEqual(
    await extensionPluginOff(workspace, { CLAUDE_CONFIG_DIR: config }),
    {
      "subagent-platform@shemarlindie": false,
      "subagent-platform@local-dev": false,
    },
  );
});
