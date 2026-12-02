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
  Record<string, { trust_level?: string | null }> | null | undefined;

/** Codex checks the checkout's own entry before the main worktree's entry. */
export async function folderDecisionSource(
  cwd: string,
  projects: ProjectEntries,
) {
  const explicit = projects?.[cwd]?.trust_level;
  if (explicit) return { choice: folderChoice.parse(explicit), source: cwd };

  if (
    !projects ||
    !Object.keys(projects).length ||
    !(await gitWorkTreeRoot(cwd))
  ) {
    return;
  }

  const listing = await git(
    cwd,
    ["worktree", "list", "--porcelain", "-z"],
    undefined,
    undefined,
    5000,
  );

  const entries = listing.split("\0\0").map((entry) => entry.split("\0", 1)[0]);
  const main = entries[0]?.slice("worktree ".length);
  const inherited = main && projects[main]?.trust_level;

  if (main && inherited && entries.includes("worktree " + cwd)) {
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
