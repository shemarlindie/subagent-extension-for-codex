import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { copyCommittedRepository } from "../../../../../tests/support/repository-test-harness.ts";
import { git } from "../../../../core/service/features/workspaces/git.ts";
import { folderDecisionSource, trustedSkillProject } from "./project-trust.ts";

it("resolves linked checkout trust for project settings and skills", async () => {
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

  const entries = { [main]: { trust_level: "untrusted" } };

  expect(await folderDecisionSource(workspace, entries)).toEqual({
    source: main,
    choice: "untrusted",
  });
});
