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

interface SettingRowProps extends SettingsControls {
  row: Exclude<SettingRow, { kind: "models" }>;
  loading?: boolean;
  searchNoteId?: string;
}

/** IDs for descriptions rendered alongside a control, in reading order. */
function rowDescriptions(
  row: SettingRowProps["row"],
  id: string,
  searchNoteId?: string,
) {
  const warning = row.kind === "select" ? row.warning : undefined;
  const warningId = warning && `${id}-warning`;

  const secondaryLabelId =
    row.kind === "switch" && row.secondaryLabel
      ? `${id}-secondary-label`
      : undefined;

  const describedBy = descriptionIds(
    secondaryLabelId,
    row.help?.length ? helpId(row.path) : undefined,
    searchNoteId,
    warningId,
  );

  return { warning, warningId, secondaryLabelId, describedBy };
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
  const { name, enabledName = name } = rowFieldNames(row);
  const id = `setting-${name}`;

  const { warning, warningId, secondaryLabelId, describedBy } = rowDescriptions(
    row,
    id,
    searchNoteId,
  );

  const { errors } = useFormState({ control, name });
  const error = errors[name];
  const errorId = `${id}-error`;
  const describedByWithError = descriptionIds(describedBy, error && errorId);

  const loadingLabel = `Loading ${row.label.toLowerCase()}`;

  const inputProps = {
    id,
    className: loading ? "settings-loading-input" : undefined,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedByWithError,
  };

  const input = (child: React.ReactNode) =>
    loading ? (
      <AsyncControl loading label={loadingLabel}>
        {child}
      </AsyncControl>
    ) : (
      child
    );

  const title = <SettingsSearchHighlight text={row.label} />;
  let heading: React.ReactNode;
  let field: React.ReactNode;
  const inline = row.kind === "budget" || row.kind === "switch";

  if (!inline) {
    heading = (
      <label htmlFor={id} className="setting-label">
        {title}
      </label>
    );

    field =
      row.kind === "select" ? (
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
          loading={loading}
          loadingLabel={loadingLabel}
          placeholder={loading ? "Loading…" : undefined}
        />
      ) : (
        input(
          <input
            {...inputProps}
            type="text"
            spellCheck={false}
            autoComplete="off"
            maxLength={row.maxLength}
            disabled={loading}
            // Checked by the form, like budgets: inactive panels are hidden.
            {...register(name, {
              validate: (value) =>
                new RegExp(`^(?:${row.pattern})$`).test(value) ||
                `${row.label} has characters a branch name can't use.`,
            })}
          />,
        )
      );
  } else {
    const on = form[enabledName] === "true";
    const locked = row.kind === "switch" ? row.lockedValue : undefined;

    heading =
      row.kind === "budget" ? (
        <span id={`${id}-label`} className="setting-label">
          {title}
        </span>
      ) : (
        <div className="setting-switch-heading">
          <label
            id={`${id}-label`}
            htmlFor={`${id}-switch`}
            className="setting-label"
          >
            {title}
          </label>
          {row.secondaryLabel && (
            <span className="setting-secondary-label" id={secondaryLabelId}>
              <SettingsSearchHighlight text={row.secondaryLabel} />
            </span>
          )}
        </div>
      );

    field = (
      <>
        {/* Turning the limit back on restores its remembered amount. */}
        {row.kind === "budget" && (
          <span
            className="setting-amount"
            data-off={(!loading && !on) || undefined}
          >
            {input(
              <input
                {...inputProps}
                type="number"
                inputMode="decimal"
                min={row.min}
                max={row.max}
                step="any"
                required={on}
                disabled={!on || loading}
                aria-label={`${row.label} (${row.unit})`}
                // The form checks this itself: inactive panels are hidden,
                // where the browser cannot point to the field. A limit that is
                // off may be blank, but an amount it would restore must fit.
                {...register(name, {
                  validate: (value, all) =>
                    (value === ""
                      ? all[enabledName] !== "true"
                      : Number.isFinite(Number(value)) &&
                        Number(value) >= row.min &&
                        (row.max === undefined || Number(value) <= row.max)) ||
                    (row.max === undefined
                      ? `Enter an amount of at least ${row.min} ${row.unit}.`
                      : `Enter an amount from ${row.min} to ${row.max} ${row.unit}.`),
                })}
              />,
            )}
            <span className="setting-unit">{row.unit}</span>
          </span>
        )}
        <Controller
          control={control}
          name={enabledName}
          render={({ field }) => (
            <FormSwitch
              id={`${id}-switch`}
              checked={locked ?? field.value === "true"}
              disabled={locked !== undefined}
              onCheckedChange={(value) => field.onChange(String(value))}
              onBlur={field.onBlur}
              labelId={`${id}-label`}
              describedBy={describedByWithError}
              loading={loading}
            />
          )}
        />
      </>
    );
  }

  return (
    <div className={inline ? "setting-row setting-row-inline" : "setting-row"}>
      <div className="setting-text">
        {heading}
        <Help id={helpId(row.path)} parts={row.help} />
        {warning && (
          <p id={warningId} className="help warn">
            {warning}
          </p>
        )}
      </div>
      <div className="setting-control">{field}</div>
      <FormFieldError
        id={errorId}
        className="setting-error"
        message={error?.message}
      />
    </div>
  );
}
