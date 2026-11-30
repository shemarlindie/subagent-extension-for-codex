import { createContext, useContext } from "react";
import {
  Controller,
  useFormState,
  type Control,
  type UseFormRegister,
} from "react-hook-form";

import { Button } from "../../shared/components/button/button.tsx";
import { AsyncControl } from "../../shared/forms/async-control.tsx";
import { FormFieldError } from "../../shared/forms/form-field-error.tsx";
import { FormSelect } from "../../shared/forms/form-select.tsx";
import { FormSwitch } from "../../shared/forms/form-switch.tsx";
import { descriptionIds } from "../../shared/utils/description-ids.ts";
import { workerProfileIconName } from "../tasks/list/worker-profile-icon.tsx";
import { SettingsSearchHighlight } from "./search/settings-search-highlight.tsx";
import {
  helpId,
  rowFieldNames,
  type HelpPart,
  type SettingRow,
  type Values,
} from "./settings-layout.ts";

/** The form bindings every settings control needs. */
export interface SettingsControls {
  control: Control<Values>;
  register: UseFormRegister<Values>;
}

/** What rows need from the dialog around them. */
export const SettingsContext = createContext<{
  /** Opens the section holding a setting path and focuses its field. */
  show(setting: string): void;
  /** The title of the section holding a setting path, for a link's tooltip. */
  sectionOf(setting: string): string | undefined;
  /** The paths of the section rendering a row. Links into it stay plain. */
  current: string[];
  /** The current form values. */
  form: Values;
}>({
  show: () => {},
  sectionOf: () => undefined,
  current: [],
  form: {},
});

/** Help parts in order, with each explicit link to a setting as a button. */
function LinkedText({ parts }: { parts: HelpPart[] }) {
  const settings = useContext(SettingsContext);

  return parts.map((part, index) => {
    if (typeof part === "string") {
      return <SettingsSearchHighlight key={index} text={part} />;
    }

    // A link stays plain text when its setting is in this section or missing.
    const section = settings.current.includes(part.setting)
      ? undefined
      : settings.sectionOf(part.setting);

    return section ? (
      <Button
        key={index}
        variant="text"
        underline
        title={`Show in ${section}`}
        onClick={() => settings.show(part.setting)}
      >
        <SettingsSearchHighlight text={part.text} />
      </Button>
    ) : (
      <SettingsSearchHighlight key={index} text={part.text} />
    );
  });
}

export function Help({ id, parts }: { id: string; parts?: HelpPart[] }) {
  return parts?.length ? (
    <p id={id} className="help">
      <LinkedText parts={parts} />
    </p>
  ) : null;
}

// Booleans live in form state as "true"/"false" strings.
function SettingSwitch({
  id,
  name,
  labelId,
  describedBy,
  lockedValue,
  control,
  loading,
}: {
  id: string;
  name: string;
  labelId: string;
  describedBy?: string;
  lockedValue?: boolean;
  control: Control<Values>;
  loading: boolean;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <FormSwitch
          id={id}
          checked={lockedValue ?? field.value === "true"}
          disabled={lockedValue !== undefined}
          onCheckedChange={(checked) => field.onChange(String(checked))}
          onBlur={field.onBlur}
          loading={loading}
          labelId={labelId}
          describedBy={describedBy}
        />
      )}
    />
  );
}

function SwitchHeading({
  row,
  id,
  secondaryLabelId,
}: {
  row: Extract<SettingRow, { kind: "switch" }>;
  id: string;
  secondaryLabelId?: string;
}) {
  return (
    <div className="setting-switch-heading">
      <label
        id={`${id}-label`}
        htmlFor={`${id}-switch`}
        className="setting-label"
      >
        <SettingsSearchHighlight text={row.label} />
      </label>
      {row.secondaryLabel && (
        <span className="setting-secondary-label" id={secondaryLabelId}>
          <SettingsSearchHighlight text={row.secondaryLabel} />
        </span>
      )}
    </div>
  );
}

interface SettingRowProps extends SettingsControls {
  row: Exclude<SettingRow, { kind: "models" }>;
  loading?: boolean;
  searchNoteId?: string;
}

/** One setting: label and help beside a select, switch, or budget. */
export function SettingRowView({
  row,
  control,
  register,
  loading = false,
  searchNoteId,
}: SettingRowProps) {
  const { form } = useContext(SettingsContext);
  const { name, enabledName } = rowFieldNames(row);
  const id = `setting-${name}`;

  const warning = row.warning;
  const warningId = warning ? `${id}-warning` : undefined;

  const secondaryLabel = row.kind === "switch" ? row.secondaryLabel : undefined;
  const secondaryLabelId = secondaryLabel ? `${id}-secondary-label` : undefined;

  const describedBy = descriptionIds(
    secondaryLabelId,
    row.help?.length ? helpId(row.path) : undefined,
    searchNoteId,
    warningId,
  );

  const { errors } = useFormState({ control, name });
  const error = errors[name];
  const errorId = `${id}-error`;
  const describedByWithError = descriptionIds(describedBy, error && errorId);

  const text = (labelElement: React.ReactNode) => (
    <div className="setting-text">
      {labelElement}
      <Help id={helpId(row.path)} parts={row.help} />
      {warning && (
        <p id={warningId} className="help warn">
          {warning}
        </p>
      )}
    </div>
  );

  const withLoading = (child: React.ReactNode, label: string) =>
    loading ? (
      <AsyncControl loading label={label}>
        {child}
      </AsyncControl>
    ) : (
      child
    );

  if (row.kind === "select") {
    return (
      <div className="setting-row">
        {text(
          <label htmlFor={id} className="setting-label">
            <SettingsSearchHighlight text={row.label} />
          </label>,
        )}
        <div className="setting-control">
          <FormSelect
            control={control}
            name={name}
            id={id}
            label={row.label}
            options={row.options.map((option) => ({
              ...option,
              icon:
                row.path === "task.worker_profile"
                  ? workerProfileIconName(option.value)
                  : undefined,
            }))}
            describedBy={describedBy}
            disabled={loading}
            loading={loading}
            loadingLabel={`Loading ${row.label.toLowerCase()}`}
            placeholder={loading ? "Loading…" : undefined}
          />
        </div>
      </div>
    );
  }

  if (row.kind === "text") {
    return (
      <div className="setting-row">
        {text(
          <label htmlFor={id} className="setting-label">
            <SettingsSearchHighlight text={row.label} />
          </label>,
        )}
        <div className="setting-control">
          {withLoading(
            <input
              id={id}
              type="text"
              spellCheck={false}
              autoComplete="off"
              maxLength={row.maxLength}
              disabled={loading}
              aria-invalid={Boolean(error)}
              aria-describedby={describedByWithError}
              // Checked by the form, like budgets: inactive panels are hidden.
              {...register(name, {
                validate: (value) =>
                  new RegExp(`^(?:${row.pattern})$`).test(value) ||
                  `${row.label} has characters a branch name can't use.`,
              })}
            />,
            `Loading ${row.label.toLowerCase()}`,
          )}
        </div>
        <FormFieldError
          id={errorId}
          className="setting-error"
          message={error?.message}
        />
      </div>
    );
  }

  const on = enabledName !== undefined && form[enabledName] === "true";

  return (
    <div className="setting-row setting-row-inline">
      {/* A switch's own label toggles it. A budget's names its amount too. */}
      {text(
        row.kind === "budget" ? (
          <span id={`${id}-label`} className="setting-label">
            <SettingsSearchHighlight text={row.label} />
          </span>
        ) : (
          <SwitchHeading
            row={row}
            id={id}
            secondaryLabelId={secondaryLabelId}
          />
        ),
      )}
      <div className="setting-control">
        {/* Turning the limit back on restores its remembered amount. */}
        {row.kind === "budget" && (
          <span className="setting-amount" data-off={!on || undefined}>
            {withLoading(
              <input
                id={id}
                type="number"
                inputMode="decimal"
                min={row.min}
                max={row.max}
                step="any"
                required={on}
                disabled={!on || loading}
                aria-label={`${row.label} (${row.unit})`}
                aria-invalid={Boolean(error)}
                aria-describedby={describedByWithError}
                // The form checks this itself: inactive panels are hidden,
                // where the browser cannot point to the field. A limit that is
                // off may be blank, but an amount it would restore must fit.
                {...register(name, {
                  validate: (value, all) =>
                    (value === ""
                      ? all[enabledName ?? ""] !== "true"
                      : Number.isFinite(Number(value)) &&
                        Number(value) >= row.min &&
                        (row.max === undefined || Number(value) <= row.max)) ||
                    (row.max === undefined
                      ? `Enter an amount of at least ${row.min} ${row.unit}.`
                      : `Enter an amount from ${row.min} to ${row.max} ${row.unit}.`),
                })}
              />,
              `Loading ${row.label.toLowerCase()}`,
            )}
            <span className="setting-unit">{row.unit}</span>
          </span>
        )}
        <SettingSwitch
          id={`${id}-switch`}
          name={enabledName ?? name}
          lockedValue={row.kind === "switch" ? row.lockedValue : undefined}
          labelId={`${id}-label`}
          describedBy={describedByWithError}
          control={control}
          loading={loading}
        />
      </div>
      <FormFieldError
        id={errorId}
        className="setting-error"
        message={error?.message}
      />
    </div>
  );
}
