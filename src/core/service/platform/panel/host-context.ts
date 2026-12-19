import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

import type { GitState } from "../../../shared/tasks/model.ts";
import {
  assertPlainFolderAllowed,
  projectRepository,
} from "../../features/projects/projects.ts";
import type { Control } from "../../features/tasks/runtime/control.ts";
import { gitState, gitWorkTreeRoot } from "../../features/workspaces/git.ts";
import { within } from "../../features/workspaces/workspace.ts";

/** Fills the repository from the host directory hint when it names an approved project. */
export async function withHostRepository(
  c: Control,
  args: Record<string, unknown>,
  session = false,
) {
  if (args.repository !== undefined || args.task_id !== undefined) return args;
  const directory = args.host_directory;
  if (typeof directory !== "string") return args;

  try {
    const candidate = await hostProjectCandidate(c, directory, session);
    if (!candidate) return args;

    const repository = await projectRepository(c, candidate.repository);

    return { ...args, repository };
  } catch {
    // Unknown/remote/unapproved directories do not grant access or block the UI.
    return args;
  }
}

/** Only Git roots are added automatically, since a chat's folder may be one-off. */
export const isGitRoot = (candidate: { git?: GitState }) =>
  candidate.git === "ready" || candidate.git === "no_commits";

/** A failed probe of a folder macOS or file permissions may be hiding. */
const permissionDenied = (error: unknown) =>
  /Operation not permitted|Permission denied/.test(
    String((error as { stderr?: unknown }).stderr),
  );

/** The closest individually registered project containing a plain folder. */
export function registeredFolder(c: Control, actual: string) {
  return c.projects
    ?.list()
    .filter(
      (project) =>
        project.kind === "repository" && within(project.repository, actual),
    )
    .map((project) => project.repository)
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * A Git root or plain folder, without granting access. Only chat suggestions
 * can use a registered ancestor or show a blocked folder for manual approval.
 * A session project needs the host's own usable folder.
 */
export async function hostProjectCandidate(
  c: Control,
  directory?: string,
  session = false,
): Promise<{ repository: string; git?: GitState } | undefined> {
  if (!directory) return undefined;

  try {
    const cwd = fileURLToPath(directory);
    if (!isAbsolute(cwd)) return undefined;

    let root: string | undefined;

    try {
      root = await gitWorkTreeRoot(cwd);
    } catch (error) {
      if (!session && permissionDenied(error)) return { repository: cwd };
      throw error;
    }

    if (root) {
      return {
        repository: root,
        ...(await gitState(root).then(
          (git) => ({ git }),
          () => ({}),
        )),
      };
    }

    const actual = await realpath(cwd);

    const registered = session ? undefined : registeredFolder(c, actual);

    if (!registered) await assertPlainFolderAllowed(actual);

    return { repository: registered ?? actual, git: "none" };
  } catch {
    return undefined;
  }
}
