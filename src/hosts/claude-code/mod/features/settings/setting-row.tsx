import {
  rowFieldNames,
  type HelpPart,
  type SettingRow,
} from "../../../../../panel/features/settings/settings-layout.ts";
import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Warning } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { Switch } from "../../ui/switch.tsx";
import type { SettingsForm } from "./settings-form.ts";

/** Help as one line of text, with the settings it names in place. */
export const helpText = (parts: HelpPart[] = []) =>
  parts.map((part) => (typeof part === "string" ? part : part.text)).join("");

type SettingRowProps = {
  row: Exclude<SettingRow, { kind: "models" }>;
  form: SettingsForm;
  /** Why a search found the setting, when its label doesn't say. */
  explanation?: string | undefined;
};

/** A setting's control: a menu, a field, a switch, or a limit's two parts. */
function Control({ row, form }: SettingRowProps) {
  const { name, enabledName = name } = rowFieldNames(row);
  const value = form.form[name] ?? "";
  const on = form.form[enabledName] === "true";
  const help = row.help?.length ? helpText(row.help) : undefined;

  if (row.kind === "select") {
    return (
      <Choice
        id={`setting-${name}`}
        label={row.label}
        help={help}
        value={value}
        options={row.options}
        onSelect={(next) => form.set(name, next)}
      />
    );
  }

  if (row.kind === "text") {
    return (
      <Labeled label={row.label} help={help}>
        <Field
          id={`setting-${name}`}
          placeholder={row.label}
          value={value}
          onInput={(text) => form.set(name, text.slice(0, row.maxLength))}
        />
      </Labeled>
    );
  }

  if (row.kind === "switch") {
    const { label, secondaryLabel, lockedValue } = row;

    return (
      <Switch
        id={`setting-${name}`}
        label={secondaryLabel ? `${label} · ${secondaryLabel}` : label}
        help={help}
        checked={lockedValue ?? on}
        disabled={lockedValue !== undefined}
        onChange={(checked) => form.set(name, String(checked))}
      />
    );
  }

  return (
    <Switch
      id={`setting-${enabledName}`}
      label={`${row.label} (${row.unit})`}
      help={help}
      checked={on}
      onChange={(checked) => form.set(enabledName, String(checked))}
    >
      {on && (
        <Field
          id={`setting-${name}`}
          placeholder={row.unit}
          value={value}
          onInput={(text) => form.set(name, text)}
        />
      )}
    </Switch>
  );
}

/** One setting: its control, warning and error. */
export function SettingRowView(props: SettingRowProps) {
  const { row, form, explanation } = props;
  const error = form.errors[rowFieldNames(row).name];
  const warning = row.kind === "select" ? row.warning : undefined;

  return (
    <Box flexDirection="column">
      <Control {...props} />
      {explanation && <Help>{explanation}</Help>}
      {warning && <Warning>{warning}</Warning>}
      {error && <Failure>{error}</Failure>}
    </Box>
  );
}
