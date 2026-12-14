import { unsupportedEffortWarning } from "../../../../../core/shared/settings/settings-document.ts";
import type { SettingsSearchMatch } from "../../../../../panel/features/settings/search/settings-search.ts";
import {
  fieldName,
  type ModelScope,
} from "../../../../../panel/features/settings/settings-layout.ts";
import { Choice } from "../../ui/choice.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help, Warning } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { helpText } from "./setting-row.tsx";
import type { SettingsForm } from "./settings-form.ts";

/** A scope, and what a search found in it. */
type ScopeMatch = {
  scope: ModelScope;
  match?: SettingsSearchMatch | undefined;
};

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
      quiet
      detail={value.trim() ? "Set" : undefined}
      initiallyOpen={open}
      content={() => (
        <Box flexDirection="column" gap="xs">
          <Help>{helpText(instructions.help)}</Help>
          <Field
            id={`setting-${name}`}
            placeholder={`Instructions for ${scope.label}`}
            rows={4}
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
    <Box flexDirection="column" gap="xs">
      <Text weight="semibold">{scope.label}</Text>
      {model.options ? (
        <Choice
          id={`setting-${modelName}`}
          label="Model"
          help={model.footer}
          value={value}
          options={model.options.map(({ group, label, ...option }) => ({
            ...option,
            label: group ? `${group} · ${label}` : label,
          }))}
          onSelect={(next) => form.set(modelName, next)}
        />
      ) : (
        <Labeled label="Model" help={model.footer}>
          <Field
            id={`setting-${modelName}`}
            placeholder="Inherit"
            value={value}
            onInput={(text) => form.set(modelName, text)}
          />
        </Labeled>
      )}
      <Choice
        id={`setting-${effortName}`}
        label="Reasoning"
        value={form.form[effortName] ?? "default"}
        options={effort.options}
        onSelect={(next) => form.set(effortName, next)}
      />
      {match?.explanation && <Help>{match.explanation}</Help>}
      {warnings.map((warning) => warning && <Warning>{warning}</Warning>)}
      {form.errors[modelName] && <Failure>{form.errors[modelName]}</Failure>}
      <Instructions
        scope={scope}
        form={form}
        open={Boolean(match?.expandInstructions)}
      />
    </Box>
  );
}

/** Model and reasoning defaults, one block for each scope. */
export const ModelScopes = ({
  scopes,
  form,
}: {
  scopes: ScopeMatch[];
  form: SettingsForm;
}) => (
  <Box flexDirection="column" gap="lg">
    {scopes.map((entry) => (
      <ScopeRow {...entry} form={form} />
    ))}
  </Box>
);
