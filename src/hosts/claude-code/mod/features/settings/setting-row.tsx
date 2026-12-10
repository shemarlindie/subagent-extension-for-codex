import {
  rowFieldNames,
  type HelpPart,
  type SettingRow,
} from "../../../../../panel/features/settings/settings-layout.ts";
import { Choice } from "../../ui/choice.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Toggle } from "../../ui/toggle.tsx";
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

  if (row.kind === "select") {
    return (
      <Choice
        id={`setting-${name}`}
        label={row.label}
        value={value}
        options={row.options}
        onSelect={(next) => form.set(name, next)}
      />
    );
  }

  if (row.kind === "text") {
    return (
      <Field
        id={`setting-${name}`}
        label={row.label}
        value={value}
        onInput={(text) => form.set(name, text.slice(0, row.maxLength))}
      />
    );
  }

  if (row.kind === "switch") {
    const { label, secondaryLabel, lockedValue } = row;

    return (
      <Toggle
        id={`setting-${name}`}
        label={secondaryLabel ? `${label} · ${secondaryLabel}` : label}
        checked={lockedValue ?? on}
        disabled={lockedValue !== undefined}
        onChange={(checked) => form.set(name, String(checked))}
      />
    );
  }

  return (
    <Box flexDirection="column">
      <Toggle
        id={`setting-${enabledName}`}
        label={row.label}
        checked={on}
        onChange={(checked) => form.set(enabledName, String(checked))}
      />
      {on && (
        <Box paddingLeft={4}>
          <Field
            id={`setting-${name}`}
            label={row.unit}
            value={value}
            onInput={(text) => form.set(name, text)}
          />
        </Box>
      )}
    </Box>
  );
}

/** One setting: its control, help, warning and error. */
export function SettingRowView(props: SettingRowProps) {
  const { row, form, explanation } = props;
  const error = form.errors[rowFieldNames(row).name];
  const warning = row.kind === "select" ? row.warning : undefined;

  return (
    <Box flexDirection="column">
      <Control {...props} />
      {row.help?.length ? <Help>{helpText(row.help)}</Help> : null}
      {explanation && <Help>{explanation}</Help>}
      {warning && <Text color="warning">{warning}</Text>}
      {error && <Text color="error">{error}</Text>}
    </Box>
  );
}
