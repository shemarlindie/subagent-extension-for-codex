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

/** A worktree outside the managed folder. It and its local branch stay. @strict */
export type RetainedWorktree = {
  worktree?: string;
  branch?: string;
};

/** @strict */
export type TaskDeletionTarget = {
  id: string;
  title: string;
  repository: string;
  repositorySymlinks?: PathSymlink[];
  worktree?: string;
  worktreeWarning?: string;
  worktreeSymlinks?: PathSymlink[];
  branch?: string;
  retainedWorktree?: RetainedWorktree;
  /** False when the task has no provider session to keep or remove. */
  sessionRecorded?: false;
  session?: TaskSessionDeletionTarget;
};

/** The resources shown for confirmation before the service removes a task. @strict */
export type TaskDeletionPreview = {
  tasks: TaskDeletionTarget[];
  project?: string;
  includeSession: boolean;
  /** At least one selected provider removes the root and its entire native tree. */
  includesSessionTree?: true;
  sessionDeletion: SessionDeletionStatus;
  confirmation?: string;
};
