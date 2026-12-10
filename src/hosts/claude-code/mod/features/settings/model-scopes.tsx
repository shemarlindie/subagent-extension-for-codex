import { unsupportedEffortWarning } from "../../../../../core/shared/settings/settings-document.ts";
import type { SettingsSearch } from "../../../../../panel/features/settings/search/settings-search.ts";
import {
  fieldName,
  type ModelScope,
} from "../../../../../panel/features/settings/settings-layout.ts";
import { Choice } from "../../ui/choice.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { helpText } from "./setting-row.tsx";
import type { SettingsForm } from "./settings-form.ts";

type ScopeMatch = ReturnType<
  SettingsSearch["sectionResult"]
>["rows"][number]["scopes"][number];

type ModelScopeProps = { scope: ModelScope; form: SettingsForm };

/** A worker profile's own instructions, opened from below its model. */
function Instructions({
  scope,
  form,
  open,
}: ModelScopeProps & { open: boolean }) {
  const { instructions } = scope;
  if (!instructions) return null;
  const name = fieldName(instructions.path);
  const value = form.form[name] ?? "";

  return (
    <Disclosure
      // A search that matches the instructions opens them, apart from the
      // user's own choice outside the search.
      id={`setting-${name}${open ? "-found" : ""}`}
      title="Custom instructions"
      detail={value.trim() ? "Set" : undefined}
      initiallyOpen={open}
      content={() => (
        <Box flexDirection="column">
          <Help>{helpText(instructions.help)}</Help>
          <Field
            id={`setting-${name}`}
            label="Instructions"
            rows={3}
            value={value}
            onInput={(text) =>
              form.set(name, text.slice(0, instructions.maxLength))
            }
          />
        </Box>
      )}
    />
  );
}

/** One scope's model and reasoning defaults. */
function ScopeRow({ scope, match, form }: ScopeMatch & { form: SettingsForm }) {
  const { model, effort } = scope;
  const modelName = fieldName(model.path);
  const effortName = fieldName(effort.path);
  const value = form.form[modelName] ?? "";

  const warnings = [
    model.warning,
    effort.unsupported ? unsupportedEffortWarning : effort.warning,
  ];

  return (
    <Box flexDirection="column">
      <Text bold>{scope.label}</Text>
      <Box flexDirection="column" paddingLeft={2}>
        {model.options ? (
          <Choice
            id={`setting-${modelName}`}
            label="Model"
            value={value}
            options={model.options.map(({ group, label, ...option }) => ({
              ...option,
              label: group ? `${group} · ${label}` : label,
            }))}
            onSelect={(next) => form.set(modelName, next)}
          />
        ) : (
          <Field
            id={`setting-${modelName}`}
            label="Model"
            placeholder="Inherit"
            value={value}
            onInput={(text) => form.set(modelName, text)}
          />
        )}
        <Choice
          id={`setting-${effortName}`}
          label="Reasoning"
          value={form.form[effortName] ?? "default"}
          options={effort.options}
          onSelect={(next) => form.set(effortName, next)}
        />
        {model.footer && <Help>{model.footer}</Help>}
        {match?.explanation && <Help>{match.explanation}</Help>}
        {warnings.map(
          (warning) => warning && <Text color="warning">{warning}</Text>,
        )}
        {form.errors[modelName] && (
          <Text color="error">{form.errors[modelName]}</Text>
        )}
        <Instructions
          scope={scope}
          form={form}
          open={Boolean(match?.expandInstructions)}
        />
      </Box>
    </Box>
  );
}

/** Model and reasoning defaults, one block for each scope a search keeps. */
export const ModelScopes = ({
  scopes,
  form,
}: {
  scopes: ScopeMatch[];
  form: SettingsForm;
}) => (
  <Box flexDirection="column" gap={1}>
    {scopes.map((entry) =>
      entry.match ? <ScopeRow {...entry} form={form} /> : null,
    )}
  </Box>
);
