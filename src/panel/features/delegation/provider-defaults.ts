import {
  providerMetadata,
  readOnlyPermissionMode,
} from "../../../core/shared/providers/metadata.ts";
import { allowedPermissionMode } from "../../../core/shared/providers/policy.ts";
import { settingAt } from "../../../core/shared/settings/setting-path.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import { scalarText } from "../../../core/shared/text.ts";
import type { Worker } from "../../app/state/types.ts";

type PermissionWorker = {
  provider: string;
  profile?: string;
  info?: Pick<Worker, "metadata" | "policy">;
};

/** Sandbox choices belong to a provider, permission choices to a provider and profile. */
export function workerChanges(
  before: PermissionWorker,
  after: PermissionWorker,
) {
  const changedProvider = before.provider !== after.provider;

  return {
    changedProvider,
    switched: changedProvider || before.profile !== after.profile,
  };
}

export function providerOptionDefaults(
  { provider, profile, info }: PermissionWorker,
  settings: unknown,
) {
  const metadata = info?.metadata;
  const permissions = providerMetadata(provider, metadata)?.nativePermissions;

  const savedMode = permissions
    ? scalarText(settingAt(settings, permissions.permissionSetting), "inherit")
    : "inherit";

  const roleMode =
    readOnlyRole(profile ?? "") && readOnlyPermissionMode(provider, metadata);

  return {
    permission_mode: roleMode || allowedPermissionMode(info?.policy, savedMode),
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
