import type { ProviderMetadata } from "../../../core/shared/providers/metadata.ts";
import {
  providerMetadata,
  readOnlyPermissionMode,
} from "../../../core/shared/providers/metadata.ts";
import { allowedPermissionMode } from "../../../core/shared/providers/policy.ts";
import type { ProviderPolicy } from "../../../core/shared/providers/types.ts";
import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import { scalarText } from "../../../core/shared/text.ts";

export function providerOptionDefaults(
  provider: string,
  metadata: ProviderMetadata | undefined,
  settings: unknown,
  policy?: ProviderPolicy,
  profile?: string,
) {
  const permissions = providerMetadata(provider, metadata)?.nativePermissions;

  const savedMode = permissions
    ? scalarText(settingAt(settings, permissions.permissionSetting), "inherit")
    : "inherit";

  const roleMode =
    readOnlyRole(profile ?? "") && readOnlyPermissionMode(provider, metadata);

  return {
    permission_mode: roleMode || allowedPermissionMode(policy, savedMode),
    sandbox:
      permissions?.sandbox &&
      settingAt(settings, permissions.sandbox.setting) === true
        ? ("on" as const)
        : ("off" as const),
    // One shared setting answers for every provider with native permissions.
    approval_decider: permissions?.approvalDecider
      ? scalarText(settingAt(settings, "approvals.decider"), "user")
      : "user",
  };
}
