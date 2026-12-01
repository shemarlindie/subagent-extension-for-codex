import { createHash } from "node:crypto";

import type { SessionDeletionStatus } from "../../../../shared/providers/types.ts";
import type {
  TaskDeletionPreview,
  TaskDeletionTarget,
} from "../../../../shared/tasks/deletion-contract.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { pathSymlinks } from "../../../platform/filesystem/path-symlinks.ts";
import type { Control } from "./control.ts";

type DeletionContext = Pick<
  Control,
  "store" | "workspaces" | "providers" | "sessionOwner" | "active"
>;

export type DeletionVersions = {
  workspace: string;
  session?: string;
};

export function projectDeletionTasks(
  c: DeletionContext,
  owner: string,
  repository: string,
) {
  const tasks = c.store.all().filter((task) => task.repository === repository);

  if (tasks.some((task) => task.owner !== owner)) {
    throw new Error(
      "This project has task data owned by another user. Remove those tasks first.",
    );
  }

  return tasks;
}

export async function taskDeletionPreview(
  c: DeletionContext,
  owner: string,
  ids: string[],
  includeSession: boolean,
  project?: string,
) {
  const selected = project
    ? projectDeletionTasks(c, owner, project).map((task) => task.id)
    : ids;

  return (
    await prepareTaskDeletion(c, owner, selected, includeSession, project)
  ).preview;
}

const runningTree =
  "A session in this task tree is running or awaiting recovery. Retry after it stops.";

function ownsTree(c: DeletionContext, task: Task) {
  return c.providers.get(task.provider)?.sessionDeletionScope === "tree";
}

/** Checks the whole selection before stopping any task, including project removal. */
export function checkTreeConsent(
  c: DeletionContext,
  tasks: Task[],
  include: boolean,
  confirmation?: string,
) {
  if (!include) return;

  for (const task of tasks) {
    if (!ownsTree(c, task)) continue;
    if (c.active.has(task.id) || task.execution) throw new Error(runningTree);

    if (task.session_id && !confirmation) {
      throw new Error("Review the session tree before deleting.");
    }
  }
}

/** Records the reviewed tree before the native call so uncertain results survive a restart. */
async function removeTaskSession(
  c: DeletionContext,
  task: Task,
  versions?: DeletionVersions,
) {
  const provider = c.providers.get(task.provider);

  if (!provider?.deleteSession) {
    throw new Error("Provider session deletion is unavailable");
  }

  if (provider.sessionDeletionScope === "tree" && versions?.session) {
    task.session_deletion_version = versions.session;
    c.store.save(task);
  }

  await provider.deleteSession(task, versions?.session);
}

/** Discards local state only after native cleanup and managed workspace cleanup succeed. */
export async function discardTaskResources(
  c: DeletionContext,
  task: Task,
  include: boolean,
  versions?: DeletionVersions,
) {
  if (task.execution) {
    throw new Error(
      "Retry the held turn to reconcile its execution before deleting this task.",
    );
  }

  if (include && task.session_id) await removeTaskSession(c, task, versions);
  await c.workspaces.discard(task, versions?.workspace);
  c.store.delete(task.id, task.owner);
}

/** Checks a task that has a recorded provider session. */
async function taskSessionDeletion(
  c: DeletionContext,
  task: Task,
  verify: boolean,
): Promise<SessionDeletionStatus | undefined> {
  if (ownsTree(c, task) && (c.active.has(task.id) || task.execution)) {
    return { available: false, message: runningTree };
  }

  if (!task.session_id) return undefined;
  // Local-only confirmation binds the local targets and never opens a native session.
  if (!verify) return { available: true };

  if (task.session_owner !== c.sessionOwner(task.provider)) {
    return {
      available: false,
      message: "The session's original host cannot be verified here.",
    };
  }

  const provider = c.providers.get(task.provider);

  if (!provider?.deleteSession || !provider.sessionDeletionStatus) {
    return {
      available: false,
      message: "Provider session deletion is unavailable.",
    };
  }

  const status = await provider.sessionDeletionStatus(task);

  if (
    status.available &&
    ((!status.resources && !status.tree) ||
      !status.version ||
      (status.tree && status.tree.root !== task.session_id))
  ) {
    return {
      available: false,
      message: "The provider did not identify the session files to remove.",
    };
  }

  return status;
}

function sessionTarget(
  task: Task,
  session: SessionDeletionStatus | undefined,
  includeSession: boolean,
): Pick<TaskDeletionTarget, "session" | "sessionRecorded"> {
  if (!session) return { sessionRecorded: false };

  if (!includeSession || !session.available || !task.session_id) {
    return {};
  }

  return {
    session: {
      provider: task.provider,
      id: task.session_id,
      resources: session.resources ?? [],
      ...(session.tree ? { tree: session.tree } : {}),
    },
  };
}

/** The first unavailable session explains why the whole selection cannot be removed. */
function selectionStatus(
  previous: SessionDeletionStatus | undefined,
  session: SessionDeletionStatus | undefined,
  title: string,
) {
  if (!session || previous?.available === false) return previous;

  if (!session.available) {
    return {
      available: false,
      message: `${session.message ?? "Session files cannot be verified."} Task: ${title}`,
    };
  }

  return previous ?? { available: true };
}

async function prepareTaskDeletion(
  c: DeletionContext,
  owner: string,
  ids: string[],
  includeSession: boolean,
  project?: string,
  verifySessions = true,
) {
  const targets: TaskDeletionTarget[] = [];
  const versions = new Map<string, DeletionVersions>();
  let sessions: SessionDeletionStatus | undefined;
  let includesSessionTree = false;

  for (const id of [...new Set(ids)].sort()) {
    const task = c.store.get(id, owner);
    if (task.session_id && ownsTree(c, task)) includesSessionTree = true;
    const workspace = await c.workspaces.deletion(task);
    const repositorySymlinks = await pathSymlinks(task.repository);

    const session = await taskSessionDeletion(c, task, verifySessions);

    sessions = selectionStatus(sessions, session, task.title);

    targets.push({
      id: task.id,
      title: task.title,
      repository: task.repository,
      ...(repositorySymlinks.length ? { repositorySymlinks } : {}),
      worktree: workspace.worktree,
      ...crashWarning(task, workspace.worktree),
      worktreeSymlinks: workspace.worktreeSymlinks,
      branch: workspace.branch,
      ...(workspace.retained ? { retainedWorktree: workspace.retained } : {}),
      ...sessionTarget(task, session, includeSession),
    });

    versions.set(id, {
      workspace: workspace.version,
      session: includeSession ? session?.version : undefined,
    });
  }

  sessions ??= {
    available: false,
    message:
      targets.length === 1
        ? "This task has no recorded provider session."
        : "No selected task has a recorded provider session.",
  };

  const confirmation =
    !includeSession || sessions.available
      ? createHash("sha256")
          .update(
            JSON.stringify([
              owner,
              project,
              includeSession,
              targets,
              [...versions],
            ]),
          )
          .digest("hex")
      : undefined;

  const preview: TaskDeletionPreview = {
    tasks: targets,
    ...(project ? { project } : {}),
    includeSession,
    ...(includesSessionTree ? { includesSessionTree: true } : {}),
    sessionDeletion: sessions,
    confirmation,
  };

  return { preview, versions };
}

export async function confirmedTaskDeletion(
  c: DeletionContext,
  owner: string,
  ids: string[],
  includeSession: boolean,
  confirmation: string,
  project?: string,
) {
  const selected = project
    ? projectDeletionTasks(c, owner, project).map((task) => task.id)
    : ids;

  const prepared = await prepareTaskDeletion(
    c,
    owner,
    selected,
    includeSession,
    project,
    includeSession,
  );

  if (prepared.preview.confirmation !== confirmation) {
    throw new Error(
      "Deletion details changed. Review them again before deleting.",
    );
  }

  return prepared;
}

function crashWarning(t: Task, selected?: string) {
  return selected && t.error_code === "execution_lost"
    ? { worktreeWarning: t.error }
    : {};
}
