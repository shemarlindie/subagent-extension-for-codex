import { git } from "../../../../core/service/features/workspaces/git.ts";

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

/** A skill-only checkout has no project config layer to report its trust. */
export async function trustedSkillProject(
  cwd: string,
  layers: { disabledReason?: string | null }[],
  projects: Record<string, { trust_level?: string | null }> | null | undefined,
) {
  if (layers.length) return layers.every((layer) => !layer.disabledReason);
  const explicit = projects?.[cwd]?.trust_level;
  if (explicit) return explicit === "trusted";

  if (
    !Object.values(projects ?? {}).some(
      (entry) => entry.trust_level === "trusted",
    )
  ) {
    return false;
  }

  // Codex inherits trust from the main checkout for registered Git worktrees.
  const listing = await git(
    cwd,
    ["worktree", "list", "--porcelain", "-z"],
    undefined,
    undefined,
    5000,
  ).catch(() => "");

  const entries = listing.split("\0\0").map((entry) => entry.split("\0", 1)[0]);
  const main = entries[0]?.slice("worktree ".length);

  return Boolean(
    main &&
    entries.includes("worktree " + cwd) &&
    projects?.[main]?.trust_level === "trusted",
  );
}
