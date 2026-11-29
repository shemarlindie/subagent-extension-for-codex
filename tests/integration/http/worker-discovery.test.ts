import assert from "node:assert/strict";

import { test } from "vitest";

import { fixtureProvider } from "../../../dev/service/fixture-provider-test-helpers.ts";
import { httpFixture, panel } from "./http-test-harness.ts";

test("an unavailable Codex worker leaves Claude ready and the default", async (t) => {
  const { c, client, dir } = await httpFixture(t);
  c.providers.clear();

  c.providers.set("claude", Object.assign(fixtureProvider(), { id: "claude" }));

  c.providers.set(
    "codex",
    Object.assign(fixtureProvider({ readiness: "unavailable" }), {
      id: "codex",
    }),
  );

  const workers = panel(
    await client.callTool({ name: "list_workers", arguments: {} }),
  ).result;

  assert.ok(Array.isArray(workers));

  assert.deepEqual(
    workers.map((w) => [w.provider, w.readiness.ready]),
    [
      ["claude", true],
      ["codex", false],
    ],
  );

  const settings = await client.callTool({
    name: "get_settings",
    arguments: {},
  });

  assert.equal(
    (settings.structuredContent as { values: { task: { provider: string } } })
      .values.task.provider,
    "claude",
  );

  assert.equal(
    c.settings.taskInput("local", { repository: dir }).provider,
    "claude",
  );
});
