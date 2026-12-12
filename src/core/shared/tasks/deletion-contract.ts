import type { PathSymlink } from "../filesystem/path-contract.ts";
import type {
  SessionDeletionResource,
  SessionDeletionStatus,
  SessionDeletionTree,
} from "../providers/session-deletion-contract.ts";

/** @strict */
export type TaskSessionDeletionTarget = {
  provider: string;
  id: string;
  resources: SessionDeletionResource[];
  tree?: SessionDeletionTree;
};

/** A worktree and branch that cannot be verified for removal. @strict */
export type RetainedWorktree = {
  missingCheckout?: true;
  worktree?: string;
  branch?: string;
};

/** What has to stop before a task is archived or deleted. @strict */
export type PendingWork = {
  /** A turn runs or waits to start. */
  turn: boolean;
  /** The question or permission request waiting for an answer, as text. */
  request?: string;
  /** Messages waiting for a turn, including steers the worker hasn't taken. */
  queued: string[];
};

/** @strict */
export type TaskDeletionTarget = {
  id: string;
  title: string;
  repository: string;
  repositorySymlinks?: PathSymlink[];
  worktree?: string;
  worktreeWarning?: string;
  /** Git changes that project removal would discard. */
  changedFiles?: number;
  untrackedFiles?: number;
  worktreeSymlinks?: PathSymlink[];
  branch?: string;
  retainedWorktree?: RetainedWorktree;
  /** False when the task has no provider session to keep or remove. */
  sessionRecorded?: false;
  session?: TaskSessionDeletionTarget;
  /** Work that stops before deletion. The confirmation leaves it out. */
  pending?: PendingWork;
};

/** The resources shown for confirmation before the service removes a task. @strict */
export type TaskDeletionPreview = {
  tasks: TaskDeletionTarget[];
  project?: string;
  missing?: string[];
  includeSession: boolean;
  sessionDeletion: SessionDeletionStatus;
  confirmation?: string;
};
