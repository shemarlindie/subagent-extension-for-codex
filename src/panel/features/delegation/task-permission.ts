import { useEffect } from "react";
import type { UseFormSetValue } from "react-hook-form";

import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import {
  allowedPermissionMode,
  blockedReason,
  withBlockedOptions,
} from "../../../core/shared/providers/policy.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import type { Worker } from "../../app/state/types.ts";
import type { DelegateValues } from "./delegate-values.ts";
import { workerChoice } from "./delegation.ts";
import {
  inheritedPermissionMode,
  withInheritedMode,
} from "./inherited-permission.ts";

export function taskPermission(
  worker: string,
  info: Worker | undefined,
  selected: string,
) {
  const { provider, profile } = workerChoice(worker);

  const permissions = providerMetadata(
    provider,
    info?.metadata,
  )?.nativePermissions;

  const required =
    readOnlyRole(profile ?? "") && permissions?.requiredReadOnlyModeHelp
      ? permissions.readOnlyMode
      : undefined;

  return {
    permissions,
    required,
    value: required ?? allowedPermissionMode(info?.policy, selected),
  };
}

/** Keep both forms and restored drafts aligned with the mode the worker runs. */
export function useTaskPermission(
  worker: string,
  info: Worker | undefined,
  selected: string,
  setValue: UseFormSetValue<DelegateValues>,
  defaults: unknown,
) {
  const { permissions, required, value } = taskPermission(
    worker,
    info,
    selected,
  );

  useEffect(() => {
    if (value !== selected) setValue("permission_mode", value);
  }, [value, selected, setValue]);

  const inheritedMode = inheritedPermissionMode(worker, defaults, info);
  const nativeOptions = permissions?.options;

  const options = withInheritedMode(
    nativeOptions && withBlockedOptions(nativeOptions, info?.policy),
    inheritedMode,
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
    blocked: required && blockedReason(info?.policy, required),
  };
}
