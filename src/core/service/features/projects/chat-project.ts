import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";

import {
  hostProjectCandidate,
  isGitRoot,
  registeredFolder,
} from "../../platform/panel/host-context.ts";
import type { Control } from "../tasks/runtime/control.ts";
import { listedWorktrees, worktreeMain } from "../workspaces/checkout.ts";
import { gitRepositoryRoot, gitWorkTreeRoot } from "../workspaces/git.ts";
import { within } from "../workspaces/workspace.ts";
import { projectRepository } from "./projects.ts";

/** True when an existing grant, including an approved parent, covers the root. */
async function isApproved(c: Control, root: string) {
  return !!(await projectRepository(c, root).catch(() => undefined));
}

/**
 * Register the thread's Git root when a task is started from that thread.
 * A folder without Git stays the user's choice.
 * `directory` is the host's hint from transport metadata. Model tool arguments
 * cannot supply it.
 * `repository` is the task target: an explicit target must be inside the thread
 * root, while an omitted one may use it as the task default.
 * Best-effort: a failure here never blocks the task itself.
 */
export async function autoRegisterChatProject(
  c: Control,
  owner: string,
  directory?: string,
  repository?: string,
) {
  try {
    if (!c.projects || !c.settings.values(owner).projects.auto_register_chat) {
      return undefined;
    }

    const candidate = await hostProjectCandidate(c, directory);

    if (!candidate || !isGitRoot(candidate)) return undefined;
    const root = candidate.repository;

    if (
      repository !== undefined &&
      (!isAbsolute(repository) ||
        (await gitRepositoryRoot(repository)) !== root)
    ) {
      return undefined;
    }

    // Keep existing grants as they are instead of adding a redundant narrower row.
    if (!(await isApproved(c, root))) await c.projects.register(root);

    return root;
  } catch {
    return undefined;
  }
}

const missingSessionProject =
  "This session's folder can't be used as a project. Open a session in an accessible project folder.";

/** Verify a linked worktree from the session root before running Git outside it. */
async function sessionFolder(root: string, actual: string) {
  if (within(root, actual)) return root;

  const linked = await listedWorktrees(root).catch(() => []);

  for (const { path } of linked) {
    if (
      within(path, actual) &&
      (await worktreeMain(path, [root]).catch(() => undefined))
    ) {
      return path;
    }
  }

  return undefined;
}

/** Resolve a folder to its checkout or plain project without granting a new root. */
async function sessionTarget(c: Control, root: string, repository: string) {
  if (!isAbsolute(repository)) return undefined;
  const actual = await realpath(repository).catch(() => undefined);
  if (!actual || actual === root) return actual;

  const folder = await sessionFolder(root, actual);
  if (!folder) return undefined;

  const checkout = await gitWorkTreeRoot(actual);

  if (!checkout) {
    if (folder !== root) return undefined;
    // A separately approved plain subproject keeps its own scope.
    const registered = registeredFolder(c, actual);

    return registered && within(root, registered) ? registered : root;
  }

  if (!within(folder, checkout)) return undefined;
  if (checkout === folder) return checkout;

  const open = `Open a session in the nested repository ${checkout}`;
  if (folder !== root) throw new Error(`${open}.`);

  // A worktree inside the session root inherits approval when the root is added.
  if (
    (await isApproved(c, checkout)) ||
    (await worktreeMain(checkout, [root]).catch(() => undefined))
  ) {
    return checkout;
  }

  throw new Error(`${open} or add it in the standalone console.`);
}

/** Approve only the host's session project, after checking the requested target. */
export async function sessionProject(
  c: Control,
  directory?: string,
  repository?: string,
) {
  const candidate = await hostProjectCandidate(c, directory, true);
  if (!candidate) throw new Error(missingSessionProject);

  const root = candidate.repository;

  const target =
    repository === undefined ? root : await sessionTarget(c, root, repository);

  if (!target) {
    throw new Error(
      `Tasks from this session can only use its project, ${root}, or its linked worktrees.`,
    );
  }

  if (c.projects && !(await isApproved(c, root))) {
    await c.projects.register(root);
  }

  return target;
}

/** What an unapproved project needs before a task can use it. */
function approvalStep(session: boolean, auto: boolean) {
  if (session) return "Starting a task from this session approves it.";

  return auto
    ? "Starting a task for this repository from this chat adds it automatically. Otherwise ask the user to use Allow tasks here in the panel."
    : "Ask the user to use Allow tasks here in the panel before delegating to this project.";
}

/**
 * Read-only: report the thread's project and whether it is already approved.
 * `session` marks a host whose task starts approve the session's folder.
 */
export async function currentChatProject(
  c: Control,
  owner: string,
  directory?: string,
  session = false,
) {
  const candidate = await hostProjectCandidate(c, directory, session);

  if (!candidate) {
    if (session) throw new Error(missingSessionProject);
    throw new Error(
      "The host supplied no usable local project directory. Use the absolute repository path from the task context. If it needs approval, direct the user to Add project in the panel.",
    );
  }

  const { repository: root, git } = candidate;
  const registered = await isApproved(c, root);

  const auto =
    session ||
    (isGitRoot(candidate) &&
      !!c.projects &&
      c.settings.values(owner).projects.auto_register_chat);

  return {
    repository: root,
    ...(git ? { git } : {}),
    registered,
    auto_register_on_task_start: auto,
    // Read-only callers never register; they hand the decision to the user.
    ...(registered
      ? {}
      : {
          next_step: approvalStep(session, auto),
        }),
  };
}
