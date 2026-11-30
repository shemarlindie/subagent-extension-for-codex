import type {
  FolderDecision,
  TrustPrompt,
} from "../../../core/shared/projects/folder-trust.ts";
import type { GitState } from "../../../core/shared/tasks/model.ts";
import type { Task, Worker } from "../../app/state/types.ts";
import { runsInPlace } from "../projects/selectors.ts";
import type { DelegateValues } from "./delegate-values.ts";
import { workerChoice } from "./delegation.ts";
import { taskPermission } from "./task-permission.ts";

/**
 * The `start_task` arguments for a new task's form values. A project with no
 * commit runs in place, whatever worktree default the form started from.
 */
export function startTaskArguments(
  values: DelegateValues,
  workers: Worker[],
  conversation: string | undefined,
  git?: GitState,
) {
  const strategy = runsInPlace(git)
    ? "current_repo"
    : values.workspace_strategy;

  const { provider, profile: worker_profile } = workerChoice(values.worker);
  const worker = workers.find((item) => item.provider === provider);

  const { permissions, value } = taskPermission(
    values.worker,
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
    repository: values.repository,
    description: values.description,
    provider,
    worker_profile,
    model: values.model,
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

export async function submitTask(
  tool: <T>(name: string, args: Record<string, unknown>) => Promise<T>,
  args: ReturnType<typeof startTaskArguments> & Record<string, unknown>,
  decision?: FolderDecision,
) {
  return tool<Task | TrustPrompt>("start_task", {
    ...args,
    ...(args.provider === "codex" && { folder_trust: decision ?? true }),
  });
}
