import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { allowedPermissionMode } from "../../../core/shared/providers/policy.ts";
import type { GitState } from "../../../core/shared/tasks/model.ts";
import type { Worker } from "../../app/state/types.ts";
import { runsInPlace } from "../projects/selectors.ts";
import type { DelegateValues } from "./delegate-values.ts";
import { workerChoice } from "./delegation.ts";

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

  const permissions = providerMetadata(
    provider,
    worker?.metadata,
  )?.nativePermissions;

  const nativeOptions = permissions
    ? {
        [permissions.permissionOption]: allowedPermissionMode(
          worker?.policy,
          values.permission_mode,
        ),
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
