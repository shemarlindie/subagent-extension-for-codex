import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { cleanLater, input, setup, until } from "./control-test-harness.ts";
import { setTasksArchived } from "./task-archive.ts";

test("archive cleanup removes a task's staged files and empty data folders, deleting it removes its folder, and the startup sweep removes folders of tasks that are gone", async () => {
  const { c, store, repo } = await setup();
  const t = await c.start("alice", input(repo));
  await until(() => store.get(t.id, "alice").status === "completed");

  // The turn made the staging folder. A published file keeps its folders.
  const folder = c.taskData.folder(t.id);
  const attachments = c.attachments.folder(t.id);
  const { staging, published } = c.visuals.folders(t.id);
  const staged = join(staging, "chart.svg");
  const shown = join(published, "chart.svg");
  await writeFile(staged, "x");
  await mkdir(published);
  await writeFile(shown, "x");
  await mkdir(attachments);

  const archive = async () => {
    await setTasksArchived(c, "alice", [t.id], true).sessions;
    assert.ok(existsSync(attachments));
    await cleanLater(c);
  };

  await archive();
  assert.ok(!existsSync(staged));
  assert.ok(existsSync(shown));
  assert.ok(!existsSync(attachments));

  await setTasksArchived(c, "alice", [t.id], false).sessions;
  await rm(published, { recursive: true });
  await mkdir(attachments);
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
