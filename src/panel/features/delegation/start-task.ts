import type { FolderDecision } from "../../../core/shared/projects/folder-trust.ts";
import { splitModel } from "../../../core/shared/providers/model-provider.ts";
import type { GitState } from "../../../core/shared/tasks/model.ts";
import type { Worker } from "../../app/state/types.ts";
import { runsInPlace } from "../projects/selectors.ts";
import type { DelegateValues } from "./delegate-values.ts";
import { workerChoice } from "./delegation.ts";
import { taskPermission } from "./task-permission.ts";

/**
 * The `start_task` arguments for a new task's form values and the
 * `provider:profile` worker its form placed it on. A project with no commit
 * runs in place, whatever worktree default the form started from.
 */
export function startTaskArguments(
  values: DelegateValues,
  taskWorker: string,
  workers: Worker[],
  conversation: string | undefined,
  git?: GitState,
  decision?: FolderDecision,
) {
  const strategy = runsInPlace(git)
    ? "current_repo"
    : values.workspace_strategy;

  const { provider, profile: worker_profile } = workerChoice(taskWorker);
  const worker = workers.find((item) => item.provider === provider);

  const { permissions, value } = taskPermission(
    taskWorker,
    worker,
    values.permission_mode,
  );

  const nativeOptions = permissions
    ? {
        [permissions.permissionOption]: value,
        ...(permissions.approvalDeciderOption
          ? { [permissions.approvalDeciderOption]: values.approval_decider }
          : {}),
        ...(permissions.sandbox
          ? { [permissions.sandbox.option]: values.sandbox === "on" }
          : {}),
      }
    : undefined;

  return {
    ...(nativeOptions
      ? { provider_options: { [provider]: nativeOptions } }
      : {}),
    ...(provider === "codex" && { folder_trust: decision ?? true }),
    repository: values.repository,
    description: values.description,
    provider,
    worker_profile,
    // The worker already follows a tagged model's provider.
    model: splitModel(values.model).model,
    reasoning_effort: values.reasoning_effort,
    revision: strategy === "current_repo" ? "HEAD" : values.revision,
    workspace_strategy: strategy,
    conversation_id: conversation ?? null,
    budget: {
      max_runtime_minutes:
        values.runtimeMode === "none" ? null : Number(values.runtime),
      max_cost_usd: values.costMode === "none" ? null : Number(values.cost),
    },
  };
}
