import type { ScopeInput } from "../../../core/shared/settings/model-scope.ts";
import type { SettingSection } from "../../../core/shared/settings/settings-document.ts";
import type { SettingsValues } from "../../../core/shared/settings/settings-schema.ts";

type ModelScopeValues = SettingsValues["models"]["providers"][string];

/**
 * Saved settings as the panel reads them. Reads leave out a disabled
 * provider's model defaults, so provider entries may be missing.
 */
export type Defaults = Omit<SettingsValues, "models"> & {
  models: Omit<SettingsValues["models"], "providers"> & {
    providers: Partial<Record<string, ModelScopeValues>>;
  };
};

/**
 * `get_settings` as the dialog reads it: current values, the defaults a
 * reset restores, the sections and rows, and their builder's inputs. The JSON
 * `schema` is for agents; the dialog ignores it.
 */
export type SettingsDocument = {
  values: Defaults;
  defaults: Defaults;
  sections: SettingSection[];
  /** Older services leave it out, so their sections show as saved. */
  section_input?: Omit<ScopeInput, "values">;
};
