import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { copyCommittedRepository } from "../../../../../tests/support/repository-test-harness.ts";
import { git } from "../../../../core/service/features/workspaces/git.ts";
import { folderDecisionSource, trustedSkillProject } from "./project-trust.ts";

it("inherits main checkout trust for skill-only worktrees unless the checkout is untrusted", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "skill-trust-")));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const main = join(dir, "main");
  const workspace = join(dir, "linked");
  await copyCommittedRepository(main);
  await git(main, ["worktree", "add", "--detach", workspace]);
  const projects = { [main]: { trust_level: "trusted" } };
  expect(await trustedSkillProject(workspace, [], projects)).toBe(true);

  expect(
    await trustedSkillProject(workspace, [], {
      ...projects,
      [workspace]: { trust_level: "untrusted" },
    }),
  ).toBe(false);

  expect(
    await trustedSkillProject(
      workspace,
      [{ disabledReason: "Untrusted" }],
      projects,
    ),
  ).toBe(false);
});

it("reports inherited untrusted decisions and propagates required Git lookup errors", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "folder-trust-")));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const main = join(dir, "main");
  const linked = join(dir, "linked");
  await copyCommittedRepository(main);
  await git(main, ["worktree", "add", "--detach", linked]);
  const entries = { [main]: { trust_level: "untrusted" } };

  expect(await folderDecisionSource(linked, entries)).toEqual({
    source: main,
    choice: "untrusted",
  });

  await expect(
    folderDecisionSource(join(dir, "missing"), entries),
  ).rejects.toThrow();
});
