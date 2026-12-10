import {
  providerMetadata,
  type ProviderMetadata,
} from "../../../core/shared/providers/metadata.ts";
import {
  allowedPermissionMode,
  blockedReason,
  withBlockedOptions,
} from "../../../core/shared/providers/policy.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import type { TaskWorker } from "./delegation.ts";
import { permissionChipLabel } from "./permission-label.ts";
import { providerOptionDefaults } from "./provider-defaults.ts";

/** The native mode the provider enforces for this worker role. */
export function requiredRolePermission(
  profile: string | undefined,
  permissions: ProviderMetadata["nativePermissions"],
) {
  return permissions?.requiredReadOnlyModeHelp && readOnlyRole(profile ?? "")
    ? permissions.readOnlyMode
    : undefined;
}

export function taskPermission(worker: TaskWorker, selected: string) {
  const { provider, profile, info } = worker;

  const permissions = providerMetadata(
    provider,
    info?.metadata,
  )?.nativePermissions;

  const required = requiredRolePermission(profile, permissions);

  return {
    permissions,
    required,
    value: required ?? allowedPermissionMode(info?.policy, selected),
  };
}

/** The permission field for a worker: its value, choices and help. */
export function permissionField(
  worker: TaskWorker,
  selected: string,
  defaults: unknown,
) {
  const { permissions, required, value } = taskPermission(worker, selected);

  const inheritedMode = defaults
    ? providerOptionDefaults(worker, defaults).permission_mode
    : undefined;

  const nativeOptions = permissions?.options;

  const inheritedLabel =
    inheritedMode &&
    inheritedMode !== "inherit" &&
    (permissionChipLabel(nativeOptions, inheritedMode) ?? inheritedMode);

  const options =
    nativeOptions &&
    withBlockedOptions(nativeOptions, worker.info?.policy).map((option) =>
      option.value === "inherit" && inheritedLabel
        ? {
            ...option,
            label: `${option.label} (${inheritedLabel})`,
            shortLabel: `${option.shortLabel ?? option.label} (${inheritedLabel})`,
          }
        : option,
    );

  const requiredOption =
    required && nativeOptions?.find((option) => option.value === required);

  const fixed = requiredOption
    ? {
        value,
        label: `${requiredOption.label} (required by role)`,
        shortLabel: requiredOption.label,
      }
    : undefined;

  return {
    permissions,
    value,
    inheritedMode,
    options: fixed ? [fixed] : options,
    requiredLabel: fixed?.label,
    help:
      (required && permissions?.requiredReadOnlyModeHelp) ||
      permissions?.help ||
      "This worker has no permission modes.",
    blocked: required && blockedReason(worker.info?.policy, required),
  };
}
