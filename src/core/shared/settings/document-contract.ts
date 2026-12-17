/** Help text in order: plain text, or a link naming the setting path it opens. */
export type HelpPart = string | { text: string; setting: string };

export interface SettingOption {
  value: string;
  label: string;
  description?: string;
  /** Listed but not choosable, with the reason in `description`. */
  disabled?: boolean;
  /** The heading the menu lists the option under, such as a provider's name. */
  group?: string;
  /** Other words the menu's search matches from their start, such as a provider's company. */
  keywords?: string[];
}

export interface ModelScope {
  /** A provider or a worker profile. */
  id: string;
  label: string;
  model: {
    path: string;
    label: string;
    /** Without a discovered catalog the model ID is typed instead. */
    options?: SettingOption[];
    /** A line under the menu, such as why the list is short. */
    footer?: string;
    /** The saved model won't apply, and why. */
    warning?: string;
  };
  effort: {
    path: string;
    label: string;
    options: SettingOption[];
    /** The saved effort is not supported by the scope's effective model. */
    unsupported: boolean;
    /** The saved effort won't apply, and why. */
    warning?: string;
  };
  /** A worker profile's custom instructions, shown collapsed under its models. */
  instructions?: ProseSetting;
}

/** Several lines of free text, such as instructions. */
export interface ProseSetting extends SettingRowBase {
  maxLength: number;
}

interface SettingRowBase {
  /** The setting's dotted path, such as `task.worker_profile`. */
  path: string;
  label: string;
  help?: HelpPart[];
  /** Other words settings search matches, such as synonyms. */
  keywords?: string[];
}

export interface SelectSettingRow extends SettingRowBase {
  kind: "select";
  options: SettingOption[];
  /** An explanation when the selected value conflicts with policy. */
  warning?: string;
}

export interface SwitchSettingRow extends SettingRowBase {
  kind: "switch";
  /** Display this policy value while keeping the saved preference. */
  lockedValue?: boolean;
  secondaryLabel?: string;
}

export interface TextSettingRow extends SettingRowBase {
  kind: "text";
  maxLength: number;
  /** A regular expression the whole value must match. */
  pattern: string;
}

/** A limit whose `enabled` and `amount` settings sit under its path. */
export interface BudgetSettingRow extends SettingRowBase {
  kind: "budget";
  unit: string;
  min: number;
  max?: number;
}

export interface ModelsSettingRow {
  kind: "models";
  scopes: ModelScope[];
}

/** @discriminator kind */
export type SettingRow =
  | SelectSettingRow
  | SwitchSettingRow
  | TextSettingRow
  | BudgetSettingRow
  | ModelsSettingRow;

/** Read-only policy details reported by one provider. */
export interface PolicyGroup {
  title: string;
  description: string;
  facts: { label: string; detail: string }[];
}

/** A settings dialog section. */
export interface SettingSection {
  id: string;
  title: string;
  /** Adjacent sections that share a group are listed together under its name. */
  group?: string;
  help?: HelpPart[];
  policyGroups?: PolicyGroup[];
  rows: SettingRow[];
}
