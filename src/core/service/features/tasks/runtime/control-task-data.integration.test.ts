import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { input, setup, until } from "./control-test-harness.ts";
import { setTasksArchived } from "./task-archive.ts";

test("archiving a task removes its empty data folders, deleting it removes its folder, and the startup sweep removes folders of tasks that are gone", async () => {
  const { c, store, repo } = await setup();
  const t = await c.start("alice", input(repo));
  await until(() => store.get(t.id, "alice").status === "completed");

  // The turn made the visual folders. A published file keeps its folders.
  const folder = c.taskData.folder(t.id);
  const { staging, published } = c.visuals.folders(t.id);
  const file = join(published, "1.svg");
  await writeFile(file, "x");

  const archive = () => setTasksArchived(c, "alice", [t.id], true).cleanup;
  await archive();
  assert.ok(existsSync(file));
  assert.ok(!existsSync(staging));

  await rm(file);
  await mkdir(c.attachments.folder(t.id));
  await archive();
  assert.ok(!existsSync(folder));

  await mkdir(folder);
  const orphan = c.taskData.folder(`task_${randomUUID()}`);
  await mkdir(orphan);
  await c.recover();
  assert.ok(!existsSync(orphan));
  assert.ok(existsSync(folder));

  await c.delete("alice", t.id);
  assert.ok(!existsSync(folder));
});
