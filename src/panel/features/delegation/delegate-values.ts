/** The New Task form's values, shared by its field components. */
export type DelegateValues = {
  permission_mode: string;
  approval_decider: string;
  /** Whether the task's Bash runs in the provider's sandbox. */
  sandbox: "on" | "off";
  repository: string;
  description: string;
  /** The worker profile. The provider follows from the model. */
  profile: string;
  model: string;
  reasoning_effort: string;
  revision: string;
  workspace_strategy: "" | "worktree" | "current_repo";
  runtimeMode: string;
  runtime: number | "";
  costMode: string;
  cost: number | "";
};

/** Placeholder for a select whose value is still waiting on settings or workers. */
export function pendingPlaceholder(loading: boolean) {
  return loading ? "Loading…" : "Unavailable";
}

/** A checkout without a commit can only run tasks in place. */
export function workspaceOptions(inPlace: boolean) {
  const folder = {
    value: "current_repo",
    label: inPlace
      ? "Project folder (edits apply directly)"
      : "Project folder (uncommitted changes)",
  };

  return inPlace
    ? [folder]
    : [{ value: "worktree", label: "Isolated worktree" }, folder];
}
