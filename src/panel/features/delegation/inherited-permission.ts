import type { Worker } from "../../app/state/types.ts";
import { workerChoice } from "./delegation.ts";
import { providerOptionDefaults } from "./provider-defaults.ts";

type PermissionOption = {
  value: string;
  label: string;
  shortLabel?: string;
  disabled?: boolean;
};

/**
 * The mode "Use extension setting" runs, as the service resolves it: Plan for
 * a read-only profile, else the saved mode, or its fallback when policy
 * blocks it. Unknown until settings load.
 */
export function inheritedPermissionMode(
  worker: string,
  defaults: unknown,
  info: Worker | undefined,
) {
  if (!defaults) return undefined;

  const { provider, profile = "" } = workerChoice(worker);

  return providerOptionDefaults(
    provider,
    info?.metadata,
    defaults,
    info?.policy,
    profile,
  ).permission_mode;
}

/** Names the mode on the "Use extension setting" option, once it's known. */
export const withInheritedMode = <T extends PermissionOption>(
  options: T[] | undefined,
  mode: string | undefined,
) => {
  if (mode === "inherit") return options;

  const inherited = options?.find((option) => option.value === mode);
  const name = inherited?.shortLabel ?? inherited?.label ?? mode;

  return options?.map((option) =>
    option.value === "inherit" && name
      ? {
          ...option,
          label: `${option.label} (${name})`,
          shortLabel: `${option.shortLabel ?? option.label} (${name})`,
        }
      : option,
  );
};
