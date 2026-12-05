import type { ModelChoice } from "../../../../shared/providers/types.ts";
import type { SettingsValues } from "../../../../shared/settings/settings-schema.ts";
import {
  readOnlyRole,
  type InputAuthority,
  type Start,
  type Task,
} from "../../../../shared/tasks/model.ts";
import { logEvent } from "../../../platform/logging/logger.ts";
import type { Provider } from "../../providers/types.ts";
import { gitState, WORKTREE_NEEDS_GIT } from "../../workspaces/git.ts";
import { validateBudgets } from "./budget.ts";
import {
  checkStartPolicy,
  modelRejectingEffort,
  type Requested,
} from "./policy-check.ts";
import { generateTaskTitle } from "./task-title.ts";

/**
 * A start request resolved for its provider and the owner's settings: the
 * provider's options, a generated title and a copy of the profile's
 * instructions, with what policy changed. `repository` is the resolved project
 * folder, whose settings the checks follow. Rejects requests that can't start,
 * once the provider is ready.
 */
export async function resolveStart(
  provider: Provider,
  input: Start,
  defaults: SettingsValues,
  authority: InputAuthority,
  requested: Requested,
  repository: string,
) {
  let models: Promise<ModelChoice[]> | undefined;

  const catalog = () =>
    (models ??=
      provider.models?.(defaults, repository).catch(() => []) ??
      Promise.resolve([]));

  const {
    model,
    reasoning_effort: fitted,
    limited,
  } = await checkStartPolicy(
    provider,
    input,
    defaults,
    requested,
    repository,
    catalog,
  );

  const unsupported = async (
    model: string | undefined,
    effort: string | undefined,
  ) =>
    effort && effort !== "default"
      ? modelRejectingEffort(await catalog(), model, effort)
      : undefined;

  // Skip an unsupported saved effort. A requested effort is checked against the final model below.
  const rejecting = !requested.effort && (await unsupported(model, fitted));

  if (rejecting) {
    logEvent("info", "task.saved_effort_skipped", {
      provider: provider.id,
      model: rejecting,
      effort: fitted,
    });
  }

  const effort = rejecting ? undefined : fitted;

  // Policy may have replaced the saved effort, so check the one that runs.
  const options = provider.taskPolicy.prepareStart({
    input: { ...input, model, reasoning_effort: effort },
    defaults,
    authority,
  });

  // Later edits to the profile apply to new tasks only.
  const instructions =
    defaults.profiles[input.worker_profile].instructions.trim();

  const req = {
    ...input,
    model,
    reasoning_effort: effort,
    ...options,
    title: generateTaskTitle(input.description),
    description: input.description.trim(),
    ...(instructions ? { profile_instructions: instructions } : {}),
  };

  if (!req.description) throw new Error("Task description is required");

  const rejected = await unsupported(req.model, req.reasoning_effort);

  if (rejected) {
    throw new Error(
      `Model ${rejected} does not support ${req.reasoning_effort} reasoning`,
    );
  }

  validateBudgets(provider, req);

  if (req.workspace_strategy === "current_repo" && req.revision !== "HEAD") {
    throw new Error("Project folder workspace requires revision HEAD");
  }

  return { req, limited };
}

/**
 * Fits a start request to its project's Git state. An explicit worktree or
 * revision fails at once. A saved worktree default falls back to the project
 * folder, and a writing task records that it lost the isolation.
 */
export async function resolveProjectWorkspace(
  repository: string,
  req: Pick<Start, "revision" | "workspace_strategy" | "worker_profile">,
  defaults: SettingsValues,
  worktreeRequested: boolean,
): Promise<Pick<Task, "workspace_strategy" | "workspace_fallback">> {
  const savedWorktree = defaults.task.workspace_strategy === "worktree";

  if (req.workspace_strategy === "current_repo" && !savedWorktree) {
    return { workspace_strategy: req.workspace_strategy };
  }

  const state = await gitState(repository);
  if (state === "ready") return { workspace_strategy: req.workspace_strategy };

  if (worktreeRequested || req.revision !== "HEAD") {
    throw new Error(WORKTREE_NEEDS_GIT);
  }

  return {
    workspace_strategy: "current_repo",
    ...(!readOnlyRole(req.worker_profile)
      ? { workspace_fallback: state === "none" ? "no_git" : "no_commits" }
      : {}),
  };
}
