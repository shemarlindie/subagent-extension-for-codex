import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { input, setup, until } from "./control-test-harness.ts";
import { setTasksArchived } from "./task-archive.ts";

test("a task's data folder stays when it's archived, goes when it's deleted, and the startup sweep removes folders of tasks that are gone", async () => {
  const { c, store, repo } = await setup();
  const t = await c.start("alice", input(repo));
  await until(() => store.get(t.id, "alice").status === "completed");

  const folder = c.taskData.folder(t.id);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "data"), "x");

  await setTasksArchived(c, "alice", [t.id], true).cleanup;
  assert.ok(existsSync(join(folder, "data")));

  const orphan = c.taskData.folder(`task_${randomUUID()}`);
  await mkdir(orphan);
  await c.recover();
  assert.ok(!existsSync(orphan));
  assert.ok(existsSync(folder));

  await c.delete("alice", t.id);
  assert.ok(!existsSync(folder));
});
