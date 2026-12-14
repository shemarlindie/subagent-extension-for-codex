import type { DelegateValues } from "../../../../../panel/features/delegation/delegate-values.ts";
import { projectGit } from "../../../../../panel/features/delegation/delegation.ts";
import {
  checkoutName,
  gitTag,
  runsInPlace,
} from "../../../../../panel/features/projects/selectors.ts";
import { view } from "../../ui/view.ts";

const line = (parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).join(" · ");

/** The checkout a new task works in: its name, then how it gets a copy. */
export function workspaceSummary(
  values: Pick<
    DelegateValues,
    "repository" | "workspace_strategy" | "revision"
  >,
) {
  const { state } = view();
  const { repository, revision } = values;

  if (!repository) return { label: "Choose a project", subtitle: undefined };

  const git = projectGit(state, repository);

  const strategy = runsInPlace(git)
    ? "current_repo"
    : values.workspace_strategy;

  const worktree = strategy === "worktree";

  const project = state.projects.find((row) => row.repository === repository);

  return {
    label: checkoutName(project ?? { repository }),
    subtitle: strategy
      ? line([
          worktree ? "New worktree" : "Project folder",
          worktree && revision !== "HEAD" && revision,
          gitTag(git),
        ])
      : "Loading…",
  };
}

/** The runtime and cost limits a task starts with. */
export function limitsSummary(
  values: Pick<DelegateValues, "runtimeMode" | "runtime" | "costMode" | "cost">,
) {
  const { runtimeMode, runtime, costMode, cost } = values;
  if (!runtimeMode || !costMode) return "Loading…";

  return (
    line([
      runtimeMode === "limited" &&
        `${runtime} ${Number(runtime) === 1 ? "minute" : "minutes"}`,
      costMode === "limited" && `$${cost}`,
    ]) || "No limits"
  );
}
