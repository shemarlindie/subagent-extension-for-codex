import type { ProviderMetadata } from "../../../core/shared/providers/metadata.ts";
import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { allowedPermissionMode } from "../../../core/shared/providers/policy.ts";
import type { ProviderPolicy } from "../../../core/shared/providers/types.ts";
import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import { scalarText } from "../../../core/shared/text.ts";

export function providerOptionDefaults(
  provider: string,
  metadata: ProviderMetadata | undefined,
  settings: unknown,
  policy?: ProviderPolicy,
) {
  const permissions = providerMetadata(provider, metadata)?.nativePermissions;

  return {
    permission_mode: permissions
      ? allowedPermissionMode(
          policy,
          scalarText(
            settingAt(settings, permissions.permissionSetting),
            "inherit",
          ),
        )
      : "inherit",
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
