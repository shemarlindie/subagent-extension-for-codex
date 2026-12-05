import type { ProviderMetadata } from "../../../core/shared/providers/metadata.ts";

const compactPermissionLabels: Record<string, string> = {
  "Ask for approval": "Ask",
  "Accept edits": "Edits",
  "Bypass permission prompts": "Bypass",
  "Extension setting": "Inherit",
};

/** A chip label shortened further for a one-line summary: "Ask for approval" reads "Ask". */
export function compactPermissionLabel(chipLabel: string) {
  return compactPermissionLabels[chipLabel] ?? chipLabel;
}

/** The chip's text for a permission mode, if the provider offers it. */
export function permissionChipLabel(
  options:
    NonNullable<ProviderMetadata["nativePermissions"]>["options"] | undefined,
  value: string,
) {
  const option = options?.find((candidate) => candidate.value === value);

  return option?.shortLabel ?? option?.label;
}
