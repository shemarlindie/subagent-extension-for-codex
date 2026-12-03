import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { serviceFileRules } from "./permissions.ts";

it("protects Linux service state even when the workspace contains the data directory", async () => {
  const repo = await mkdtemp(join(tmpdir(), "codex-policy-"));
  onTestFinished(() => rm(repo, { recursive: true, force: true }));
  const data = join(repo, "state");
  const rules = await serviceFileRules(data, repo, "linux");

  const denied = Object.entries(rules)
    .filter(([, access]) => access === "deny")
    .map(([path]) => path);

  for (const name of [
    "service.sqlite-wal",
    "service.log.1",
    "timing.jsonl",
    "attachments/staged",
    "admin-token",
    "codex-workers",
    "backups",
  ]) {
    expect(
      denied.some((pattern) => matchesGlob(data + "/" + name, pattern)),
    ).toBe(true);
  }

  for (const folder of ["worktrees", "attachments"]) {
    expect(
      denied.some((pattern) => matchesGlob(join(data, folder), pattern)),
    ).toBe(false);
  }

  expect((await stat(join(data, "attachments", "staged"))).isDirectory()).toBe(
    true,
  );

  expect((await stat(join(data, "backups"))).isDirectory()).toBe(true);
  expect(rules[data]).toBe("read");

  expect(
    (await serviceFileRules(data, join(data, "worktrees", "task"), "linux"))[
      data
    ],
  ).toBeUndefined();

  expect((await serviceFileRules(data, repo, "darwin"))[data]).toBe("deny");
});
