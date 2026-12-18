import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";

import {
  hostProjectCandidate,
  isGitRoot,
} from "../../platform/panel/host-context.ts";
import type { Control } from "../tasks/runtime/control.ts";
import { linkedCheckout } from "../workspaces/checkout.ts";
import { gitRepositoryRoot } from "../workspaces/git.ts";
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

/** Whether a task target is the project root, a folder inside it or one of its linked checkouts. */
async function insideProject(root: string, repository: string) {
  if (!isAbsolute(repository)) return false;
  const actual = await realpath(repository).catch(() => undefined);
  if (!actual) return false;

  return (
    within(root, actual) || (await linkedCheckout(actual)).project === root
  );
}

/**
 * For a host whose directory is the folder the session runs in: approves that
 * folder's Git root, or the folder itself without Git, and returns the task's
 * repository, which defaults to it. Refuses a target outside it. Without a
 * usable directory, the target must already be approved, as for other hosts.
 */
export async function sessionProject(
  c: Control,
  directory?: string,
  repository?: string,
) {
  const candidate = await hostProjectCandidate(c, directory);

  if (!candidate) {
    if (repository !== undefined) return repository;

    throw new Error(
      "This session's folder can't be used as a project. Pass an approved folder as repository.",
    );
  }

  const root = candidate.repository;

  if (repository !== undefined && !(await insideProject(root, repository))) {
    throw new Error(
      `Tasks from this session can only use its project, ${root}, or a folder inside it.`,
    );
  }

  if (c.projects && !(await isApproved(c, root))) {
    await c.projects.register(root);
  }

  return repository ?? root;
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
  const candidate = await hostProjectCandidate(c, directory);

  if (!candidate) {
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
