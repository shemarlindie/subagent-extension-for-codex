import type { EventPayloadMap } from "../../../../../core/shared/events/event-contract.ts";
import { providerMetadata } from "../../../../../core/shared/providers/metadata.ts";
import { optionsForProvider } from "../../../../../core/shared/providers/options.ts";
import {
  flexibleModel,
  modelName,
  resolvedModel,
} from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
import { settingAt } from "../../../../../core/shared/settings/setting-path.ts";
import type { ChatItem } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { Task, Worker } from "../../../../app/state/types.ts";
import {
  compactPermissionLabel,
  permissionChipLabel,
} from "../../../delegation/permission-label.ts";
import { compactReasoningLabel } from "../../../delegation/setting-labels.ts";
import { requiredRolePermission } from "../../../delegation/task-permission.ts";

type RunSetting = {
  name: string;
  label: string;
  compact?: string;
  requested?: string;
  reason?: string;
};

type Limit = EventPayloadMap["agent.limited"];

/** Keep the latest recorded explanation for each setting in this task's chat. */
export function latestSettingLimits(items: ChatItem[] | undefined) {
  const limits = new Map<string, Limit>();

  for (const item of items ?? []) {
    if (item.kind === "note" && item.limit) {
      // Standalone notices name the effective value first. The tooltip already shows it.
      const reason = item.text.replace(/^Running with .*?\.(?:\s+|$)/u, "");
      limits.set(item.limit.setting, { ...item.limit, reason });
    }
  }

  return limits;
}

function matchingReason(
  limit: Limit | undefined,
  requested: unknown,
  effective: string,
) {
  return limit && limit.requested === requested && limit.effective === effective
    ? limit.reason
    : undefined;
}

/** Read session-reported values independently of the labels used in task details. */
export function effectiveRunSettings(task: Task) {
  const options = optionsForProvider(task.provider_options, task.provider);
  const model = settingAt(options.effective, "model");
  const effort = settingAt(options.effective, "effort");

  return {
    options,
    model: typeof model === "string" ? model : undefined,
    effort: typeof effort === "string" ? effort : undefined,
  };
}

/** Build the footer and tooltip from the same effective and requested values. */
export function runSettings(
  task: Task,
  worker: Worker | undefined,
  effective: ReturnType<typeof effectiveRunSettings>,
  limits: Map<string, Limit>,
): RunSetting[] {
  const reasoning = effective.effort ?? (task.reasoning_effort || "default");

  const settings: RunSetting[] = [
    modelSetting(
      task,
      worker?.models ?? [],
      effective.model,
      limits.get("model"),
    ),
    {
      name: "Reasoning",
      label:
        reasoning === "default" ? "Default reasoning" : titleCase(reasoning),
      compact: compactReasoningLabel(reasoning),
      reason: matchingReason(
        limits.get("reasoning_effort"),
        task.reasoning_effort,
        reasoning,
      ),
      requested:
        task.reasoning_effort &&
        task.reasoning_effort !== "default" &&
        task.reasoning_effort !== reasoning
          ? titleCase(task.reasoning_effort)
          : undefined,
    },
  ];

  const permission = permissionSetting(task, worker, effective.options, limits);
  if (permission) settings.push(permission);

  return settings;
}

/** A policy fallback to Default can leave the original model only in the limit notice. */
function modelSetting(
  task: Task,
  models: readonly ModelChoice[],
  effective: string | undefined,
  limit: Limit | undefined,
): RunSetting {
  const model = effective ?? task.model;
  const label = model ? modelName(models, model) : "Default model";

  const fallback =
    (!task.model || task.model === "default") && limit?.effective === "default";

  const requested = fallback ? limit.requested : task.model;

  const changed =
    requested &&
    !flexibleModel(requested) &&
    resolvedModel(models, requested) !== resolvedModel(models, model);

  return {
    name: "Model",
    label,
    compact: label,
    requested: changed ? modelName(models, requested) : undefined,
    reason: fallback
      ? limit.reason
      : matchingReason(limit, requested, model ?? ""),
  };
}

/** Resolve the provider's permission key and labels from the same metadata as the task form. */
function permissionSetting(
  task: Task,
  worker: Worker | undefined,
  options: Record<string, unknown>,
  limits: Map<string, Limit>,
): RunSetting | undefined {
  const native = providerMetadata(
    task.provider,
    worker?.metadata,
  )?.nativePermissions;

  if (!native) return undefined;

  const requested = options[native.permissionOption];
  const required = requiredRolePermission(task.worker_profile, native);

  const mode =
    settingAt(options.effective, native.permissionOption) ??
    required ??
    requested;

  if (typeof mode !== "string") return undefined;

  const label = permissionChipLabel(native.options, mode) ?? mode;

  return {
    name: "Permissions",
    label,
    compact: compactPermissionLabel(label),
    reason:
      matchingReason(limits.get(native.permissionOption), requested, mode) ??
      (mode === required
        ? `${titleCase(task.worker_profile)} tasks require ${label} permissions.`
        : undefined),
    requested:
      typeof requested === "string" && requested !== mode
        ? (permissionChipLabel(native.options, requested) ?? requested)
        : undefined,
  };
}
