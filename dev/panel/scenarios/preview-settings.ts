import "../../../src/providers/register.ts";

import { settingsSections } from "../../../src/core/shared/settings/settings-document.ts";
import {
  settingsDefaults,
  withSetting,
} from "../../../src/core/shared/settings/settings-schema.ts";
import { previewCodexWorker } from "./about.ts";
import { previewCatalog } from "./preview-models.ts";
import type { PreviewOptions } from "./tools.ts";

// A new user's settings with the development workers enabled, as the service reports them.
export const previewSettingsDefaults = (() => {
  const defaults = settingsDefaults("claude");
  const { claude, codex } = defaults.models.providers;

  return {
    ...defaults,
    models: { ...defaults.models, providers: { claude, codex } },
  };
})();

export function previewSettings(
  options: Pick<PreviewOptions, "autoRegisterChatProject" | "managedPolicy">,
) {
  const base = withSetting(
    withSetting(
      previewSettingsDefaults,
      "projects.auto_register_chat",
      options.autoRegisterChatProject ?? true,
    ),
    "models.providers.claude.model",
    // Blank under a policy, so Claude inherits the managed default.
    options.managedPolicy?.claude ? "" : "sonnet",
  );

  const values = options.managedPolicy?.claude
    ? withSetting(base, "providers.claude.permission_mode", "auto")
    : base;

  const sectionInput = {
    providers: ["claude", "codex"],
    catalogs: [
      { provider: "claude", ...previewCatalog(options.managedPolicy?.claude) },
      { ...previewCodexWorker, policy: options.managedPolicy?.codex },
    ],
  };

  return {
    schema: { type: "object", properties: {} },
    values,
    defaults: previewSettingsDefaults,
    sections: settingsSections({ ...sectionInput, values }),
    section_input: sectionInput,
  };
}
