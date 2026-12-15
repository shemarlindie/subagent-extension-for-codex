import type { DelegateValues } from "../../../../../panel/features/delegation/delegate-values.ts";
import { settingsSummary } from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import {
  checkoutName,
  gitTag,
} from "../../../../../panel/features/projects/selectors.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { view } from "../../ui/view.ts";
import type { NewTaskDraft } from "./new-task-draft.ts";

const line = (parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).join(" · ");

/** The checkout a new task works in: its name, then how it gets a copy. */
export function workspaceSummary({ values, git }: NewTaskDraft) {
  const { repository, revision, workspace_strategy: strategy } = values;

  if (!repository) return { label: "Choose a project", subtitle: undefined };

  const worktree = strategy === "worktree";

  const project = view().state.projects.find(
    (row) => row.repository === repository,
  );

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

/** The selected model with its reasoning level and permission mode. */
export function workerSummary(
  { values, project, permission, worker }: NewTaskDraft,
  options: NewTaskDraft["options"] | undefined,
) {
  if (!options) return { label: "Loading settings…" };

  const { model, details } = settingsSummary(
    options,
    project.workers,
    permission,
    [values.model, values.reasoning_effort, permission.value],
  );

  return {
    label: model,
    subtitle: line([
      worker.provider && providerName(worker.provider, project.workers),
      details,
    ]),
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
