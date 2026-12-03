import { realpath } from "node:fs/promises";

import {
  git,
  gitWorkTreeRoot,
} from "../../../../core/service/features/workspaces/git.ts";
import { folderChoice } from "../../../../core/shared/projects/folder-trust.ts";

/** The CLI consumes the projects table when building its config layers, before it applies dotted overrides. */
export function projectTrust(
  repository: string,
  workspace: string,
  enabled: boolean,
) {
  if (enabled) return [];

  const projects = [...new Set([repository, workspace])].map(
    (dir) => JSON.stringify(dir) + '={trust_level="untrusted"}',
  );

  return ["-c", "projects={" + projects.join(",") + "}"];
}

type ProjectEntries =
  Partial<Record<string, { trust_level?: string | null }>> | null | undefined;

/** Codex checks the checkout's physical path, its saved path, then the main worktree. */
export async function folderDecisionSource(
  cwd: string,
  projects: ProjectEntries,
) {
  if (!projects || !Object.keys(projects).length) return;

  const physical = await realpath(cwd).catch(() => cwd);
  const source = [physical, cwd].find((path) => Object.hasOwn(projects, path));

  if (source) {
    const choice = projects[source]?.trust_level;

    return choice ? { choice: folderChoice.parse(choice), source } : undefined;
  }

  if (!(await gitWorkTreeRoot(physical))) return;

  const listing = await git(
    physical,
    ["worktree", "list", "--porcelain", "-z"],
    undefined,
    undefined,
    5000,
  );

  const entries = listing.split("\0\0").map((entry) => entry.split("\0", 1)[0]);
  const main = entries[0]?.slice("worktree ".length);
  const inherited = main && projects[main]?.trust_level;

  if (main && inherited && entries.includes("worktree " + physical)) {
    return { choice: folderChoice.parse(inherited), source: main };
  }

  return undefined;
}

/** A skill-only checkout has no project config layer to report its trust. */
export async function trustedSkillProject(
  cwd: string,
  layers: { disabledReason?: string | null }[],
  projects: ProjectEntries,
) {
  if (layers.length) return layers.every((layer) => !layer.disabledReason);

  return (await folderDecisionSource(cwd, projects))?.choice === "trusted";
}
