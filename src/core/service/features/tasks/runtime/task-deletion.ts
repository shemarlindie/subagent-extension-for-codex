import { hash } from "node:crypto";

import type { SessionDeletionStatus } from "../../../../shared/providers/types.ts";
import type {
  TaskDeletionPreview,
  TaskDeletionTarget,
} from "../../../../shared/tasks/deletion-contract.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { withPendingWork } from "../../../../shared/tasks/pending-work.ts";
import { pathSymlinks } from "../../../platform/filesystem/path-symlinks.ts";
import type { Control } from "./control.ts";

const unavailable = (message: string) => ({ available: false, message });

export type ProjectSelection = string | { missing: string[] };

/** The owned tasks and resources that one deletion request may review or remove. */
export class DeletionSelection {
  private versions = new Map<string, { workspace: string; session?: string }>();

  constructor(
    private c: Control,
    readonly owner: string,
    private scope: ProjectSelection | string[],
    private includeSession: boolean,
    private discardChanges = false,
  ) {}

  /** Exact checkouts held against new starts during project removal. */
  get repositories() {
    if (Array.isArray(this.scope)) return [];

    return typeof this.scope === "string" ? [this.scope] : this.scope.missing;
  }

  private async checkMissing(repository?: string) {
    if (typeof this.scope === "string" || Array.isArray(this.scope)) return;

    if (!this.c.projects) {
      throw new Error("Project management is unavailable in this service.");
    }

    await this.c.projects.missingRegistrations(
      repository ? [repository] : this.scope.missing,
      true,
    );
  }

  private tasks(held?: Set<string>) {
    const { c, owner, scope } = this;

    if (Array.isArray(scope)) {
      return [...new Set(scope)].map((id) => {
        const task = c.store.get(id, owner);
        if (held?.has(id)) throw new Error("Task is being deleted");

        return task;
      });
    }

    const tasks = c.store.all(this.repositories);

    if (tasks.some((task) => task.owner !== owner)) {
      throw new Error(
        "This project has task data owned by another user. Remove those tasks first.",
      );
    }

    return tasks;
  }

  /** Check the entire selection before acquiring any of its deletion holds. */
  hold(held: Set<string>, confirmation?: string) {
    const tasks = this.tasks(held);

    // Native session deletion always needs a reviewed preview.
    if (
      this.includeSession &&
      !confirmation &&
      tasks.some((task) => task.session_id)
    ) {
      throw new Error("Review the session files before deleting.");
    }

    const ids = tasks.map((task) => task.id);

    if (this.repositories.length && ids.some((id) => held.has(id))) {
      throw new Error(
        "A project task is already being removed. Wait and retry.",
      );
    }

    for (const id of ids) held.add(id);

    return ids;
  }

  /** Discards local state only after native cleanup and managed workspace cleanup succeed. */
  async discard(id: string) {
    const { c } = this;
    const task = c.store.get(id, this.owner);
    const versions = this.versions.get(id);
    await this.checkMissing(task.repository);

    if (this.includeSession && task.session_id) {
      const provider = c.providers.get(task.provider);

      if (!provider?.deleteSession) {
        throw new Error("Provider session deletion is unavailable");
      }

      if (provider.sessionDeletionScope === "tree" && versions?.session) {
        // A restart can retry the reviewed tree if native deletion partly succeeds.
        task.session_deletion_version = versions.session;
        c.store.save(task);
      }

      await provider.deleteSession(task, versions?.session);
    }

    await c.workspaces.discard(
      task,
      versions?.workspace,
      typeof this.scope === "string",
    );

    c.store.delete(task.id, task.owner);
  }

  /** Checks a task that has a recorded provider session. */
  private async session(task: Task): Promise<SessionDeletionStatus> {
    const { c } = this;

    if (task.session_owner !== c.sessionOwner(task.provider)) {
      return unavailable(
        "The session's original host cannot be verified here.",
      );
    }

    const provider = c.providers.get(task.provider);

    if (!provider?.deleteSession || !provider.sessionDeletionStatus) {
      return unavailable("Provider session deletion is unavailable.");
    }

    const status = await provider.sessionDeletionStatus(task);

    if (
      status.available &&
      ((!status.resources && !status.tree) ||
        !status.version ||
        (status.tree && status.tree.root !== task.session_id))
    ) {
      return unavailable(
        "The provider did not identify the session files to remove.",
      );
    }

    return status;
  }

  /** Inspect local ownership before asking a provider about its recorded session. */
  private async target(task: Task, verifySession: boolean) {
    const workspace = await this.c.workspaces.deletion(
      task,
      typeof this.scope === "string",
    );

    const repositorySymlinks = await pathSymlinks(task.repository);

    const session =
      verifySession && task.session_id ? await this.session(task) : undefined;

    const target: TaskDeletionTarget = {
      id: task.id,
      title: task.title,
      repository: task.repository,
      ...(repositorySymlinks.length ? { repositorySymlinks } : {}),
      worktree: workspace.worktree,
      changedFiles: workspace.changedFiles,
      untrackedFiles: workspace.untrackedFiles,
      ...(workspace.worktree && task.error_code === "execution_lost"
        ? { worktreeWarning: task.error }
        : {}),
      worktreeSymlinks: workspace.worktreeSymlinks,
      branch: workspace.branch,
      ...(workspace.retained &&
      (workspace.retained.worktree || workspace.retained.branch)
        ? { retainedWorktree: workspace.retained }
        : {}),
    };

    if (!task.session_id) {
      target.sessionRecorded = false;
    } else if (this.includeSession && session?.available) {
      target.session = {
        provider: task.provider,
        id: task.session_id,
        resources: session.resources ?? [],
        ...(session.tree && { tree: session.tree }),
      };
    }

    this.versions.set(task.id, {
      workspace: workspace.version,
      session: this.includeSession ? session?.version : undefined,
    });

    return { target, session };
  }

  async preview(reviewed?: string) {
    const { owner, scope, includeSession } = this;
    const project = Array.isArray(scope) ? undefined : scope;
    await this.checkMissing();
    const targets: TaskDeletionTarget[] = [];
    const shown: TaskDeletionTarget[] = [];
    const tasks = this.tasks().sort((a, b) => (a.id < b.id ? -1 : 1));

    let sessions: SessionDeletionStatus = {
      available: tasks.some((task) => task.session_id),
    };

    if (!sessions.available) {
      sessions.message =
        tasks.length === 1
          ? "This task has no recorded provider session."
          : "No selected task has a recorded provider session.";
    }

    // Local-only confirmation verifies local resources without opening a native session.
    const verifySession = !reviewed || includeSession;

    for (const task of tasks) {
      const { target, session } = await this.target(task, verifySession);
      targets.push(target);
      // Pending work stops before deletion, so the confirmation leaves it out.
      shown.push(withPendingWork(target, task));

      if (sessions.available && session && !session.available) {
        sessions = unavailable(
          `${session.message ?? "Session files cannot be verified."} Task: ${task.title}`,
        );
      }
    }

    if (reviewed) await this.checkMissing();

    const identity = [
      owner,
      project,
      includeSession,
      targets,
      [...this.versions],
    ];

    const confirmation =
      !includeSession || sessions.available
        ? hash("sha256", JSON.stringify(identity))
        : undefined;

    const preview: TaskDeletionPreview = {
      tasks: shown,
      ...(typeof project === "string" ? { project } : project),
      includeSession,
      sessionDeletion: sessions,
      confirmation,
    };

    if (reviewed && confirmation !== reviewed) {
      throw new Error(
        "Deletion details changed. Review them again before deleting.",
      );
    }

    if (
      reviewed &&
      !this.discardChanges &&
      targets.some((task) => task.changedFiles)
    ) {
      throw new Error(
        "Confirm discarding uncommitted changes before removing the project.",
      );
    }

    return preview;
  }
}
