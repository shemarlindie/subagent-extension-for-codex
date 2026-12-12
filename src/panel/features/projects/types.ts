import type { GitState } from "../../../core/shared/tasks/model.ts";

export type Project = {
  repository: string;
  name?: string;
  project?: string;
  checkout_branch?: string;
  missing?: boolean;
  /** Discovered from an approved main checkout, with no separate registration. */
  inherited?: boolean;
  kind: string;
  /** Absent when the service couldn't read the folder. */
  git?: GitState;
  /** The chat's unregistered project, added when a task starts with it. */
  pending?: boolean;
};
