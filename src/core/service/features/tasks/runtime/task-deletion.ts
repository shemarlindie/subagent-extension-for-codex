import { hash } from "node:crypto";

import type { SessionDeletionStatus } from "../../../../shared/providers/types.ts";
import type {
  TaskDeletionPreview,
  TaskDeletionTarget,
} from "../../../../shared/tasks/deletion-contract.ts";
import { taskDeletionBlocker } from "../../../../shared/tasks/deletion.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { pathSymlinks } from "../../../platform/filesystem/path-symlinks.ts";
import type { Control } from "./control.ts";

const unavailable = (message: string) => ({ available: false, message });

/** The owned tasks and resources that one deletion request may review or remove. */
export class DeletionSelection {
  private versions = new Map<string, { workspace: string; session?: string }>();

  constructor(
    private c: Control,
    private owner: string,
    private scope: string | string[],
    private includeSession: boolean,
  ) {}

  /** A project removal selects every task belonging to the project. */
  get project() {
    return typeof this.scope === "string" ? this.scope : undefined;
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

    const tasks = c.store.all(scope);

    if (tasks.some((task) => task.owner !== owner)) {
      throw new Error(
        "This project has task data owned by another user. Remove those tasks first.",
      );
    }

    return tasks;
  }

  private blocker(tasks: Task[]) {
    return taskDeletionBlocker(tasks, (task) => this.c.active.has(task.id));
  }

  /** Check the entire selection before acquiring any of its deletion holds. */
  hold(held: Set<string>, confirmation?: string) {
    const tasks = this.tasks(held);

    const busy = this.blocker(tasks);

    if (busy) throw new Error(busy);

    if (
      this.includeSession &&
      !confirmation &&
      tasks.some(
        (task) =>
          task.session_id &&
          this.c.providers.get(task.provider)?.sessionDeletionScope === "tree",
      )
    ) {
      throw new Error("Review the session tree before deleting.");
    }

    const ids = tasks.map((task) => task.id);

    if (this.project !== undefined && ids.some((id) => held.has(id))) {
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

    await c.workspaces.discard(task, versions?.workspace);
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
    const workspace = await this.c.workspaces.deletion(task);
    const repositorySymlinks = await pathSymlinks(task.repository);

    const session =
      verifySession && task.session_id ? await this.session(task) : undefined;

    const target: TaskDeletionTarget = {
      id: task.id,
      title: task.title,
      repository: task.repository,
      ...(repositorySymlinks.length ? { repositorySymlinks } : {}),
      worktree: workspace.worktree,
      ...(workspace.worktree && task.error_code === "execution_lost"
        ? { worktreeWarning: task.error }
        : {}),
      worktreeSymlinks: workspace.worktreeSymlinks,
      branch: workspace.branch,
      ...(workspace.retained ? { retainedWorktree: workspace.retained } : {}),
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
    const { owner, project, includeSession } = this;
    const targets: TaskDeletionTarget[] = [];
    const tasks = this.tasks().sort((a, b) => (a.id < b.id ? -1 : 1));

    const busy = this.blocker(tasks);

    let sessions: SessionDeletionStatus = {
      available: !busy && tasks.some((task) => task.session_id),
    };

    if (!busy && !sessions.available) {
      sessions.message =
        tasks.length === 1
          ? "This task has no recorded provider session."
          : "No selected task has a recorded provider session.";
    }

    // Local-only confirmation verifies local resources without opening a native session.
    const verifySession = !busy && (!reviewed || includeSession);

    for (const task of tasks) {
      const { target, session } = await this.target(task, verifySession);
      targets.push(target);

      if (sessions.available && session && !session.available) {
        sessions = unavailable(
          `${session.message ?? "Session files cannot be verified."} Task: ${task.title}`,
        );
      }
    }

    const identity = [
      owner,
      project,
      includeSession,
      targets,
      [...this.versions],
    ];

    const confirmation =
      !busy && (!includeSession || sessions.available)
        ? hash("sha256", JSON.stringify(identity))
        : undefined;

    const preview: TaskDeletionPreview = {
      tasks: targets,
      ...(project ? { project } : {}),
      includeSession,
      sessionDeletion: sessions,
      blocked: busy,
      confirmation,
    };

    if (reviewed && confirmation !== reviewed) {
      throw new Error(
        "Deletion details changed. Review them again before deleting.",
      );
    }

    return preview;
  }
}
