import { Select } from "@base-ui/react/select";
import type { Ref } from "react";

import { Chevron } from "../chevron.tsx";
import { Icon, type IconName } from "../icons/icons.tsx";
import { LoadingSpinner } from "../loading-spinner/loading-spinner.tsx";
import { LookupField } from "./lookup-field.tsx";

export type SelectOption = {
  value: string;
  label: string;
  /** Secondary text shown under the label in the menu. */
  description?: string;
  /** Also show the secondary text under the label after selection. */
  showDescriptionInValue?: boolean;
  /** Optional leading icon for the menu option and selected value. */
  icon?: IconName;
  /** Listed but not choosable, with the reason in `description`. */
  disabled?: boolean;
  /** The heading the menu lists the option under. Consecutive options share one. */
  group?: string;
};

/** A command listed after a select's options, such as "Add project…". */
export type SelectAction = {
  label: string;
  icon?: IconName;
  onSelect: () => void;
};

/** The list value that stands for a `SelectAction`. No option may use it. */
export const SELECT_ACTION_VALUE = "\u0000action";

export type SelectFieldProps = {
  id: string;
  label: string;
  options: SelectOption[];
  searchable?: boolean;
  /** Plural noun for a search's empty message, such as "projects". */
  itemsLabel?: string;
  /** "inline" drops the border so the value reads as text, such as in a title. */
  appearance?: "inline";
  /** A line under the list, such as why it's short. */
  footer?: string;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  onBlur?: () => void;
};

export const selectTriggerClass = (
  appearance: SelectFieldProps["appearance"],
) =>
  appearance === "inline"
    ? "select-trigger select-trigger-inline"
    : "select-trigger";

function SelectTrigger({
  id,
  label,
  appearance,
  options,
  loading = false,
  loadingLabel,
  placeholder,
  required,
  invalid,
  describedBy,
  triggerRef,
  onBlur,
}: SelectFieldProps) {
  return (
    <>
      <Select.Trigger
        id={id}
        ref={triggerRef}
        className={selectTriggerClass(appearance)}
        aria-label={label}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-busy={loading || undefined}
        onBlur={onBlur}
      >
        <Select.Value className="select-value" placeholder={placeholder}>
          {(value) => {
            const option = options.find((item) => item.value === value);

            return option ? (
              <span className="select-value-content">
                {option.icon && (
                  <Icon
                    name={option.icon}
                    size={10}
                    className="select-worker-icon"
                  />
                )}
                <span
                  className="select-value-text"
                  data-has-description={
                    option.showDescriptionInValue && option.description
                      ? "true"
                      : undefined
                  }
                >
                  <span className="select-value-label">{option.label}</span>
                  {option.showDescriptionInValue && option.description && (
                    <span className="select-value-description">
                      {option.description}
                    </span>
                  )}
                </span>
              </span>
            ) : (
              placeholder
            );
          }}
        </Select.Value>
        <Select.Icon className="select-icon">
          {loading ? (
            <LoadingSpinner className="select-loading-spinner" />
          ) : (
            <Chevron />
          )}
        </Select.Icon>
      </Select.Trigger>
      {loading && (
        <span className="visually-hidden" role="status">
          {loadingLabel ?? `Loading ${label.toLowerCase()}`}
        </span>
      )}
    </>
  );
}

/** Options split into runs that share a group. Ungrouped runs have none. */
function optionRuns(options: SelectOption[]) {
  const runs: { group?: string; items: SelectOption[] }[] = [];

  for (const option of options) {
    const last = runs.at(-1);

    if (last && last.group === option.group) last.items.push(option);
    else runs.push({ group: option.group, items: [option] });
  }

  return runs;
}

function SelectItem({ option }: { option: SelectOption }) {
  return (
    <Select.Item
      value={option.value}
      className="select-item"
      disabled={option.disabled}
    >
      <span className="select-item-content">
        {option.icon && (
          <Icon name={option.icon} size={10} className="select-worker-icon" />
        )}
        <span className="select-item-text">
          <Select.ItemText>{option.label}</Select.ItemText>
          {option.description && (
            <span className="select-item-description">
              {option.description}
            </span>
          )}
        </span>
      </span>
      <Select.ItemIndicator className="select-check" aria-hidden="true">
        ✓
      </Select.ItemIndicator>
    </Select.Item>
  );
}

type SelectOptionsProps = {
  options: SelectOption[];
  /** Listed last. The owning select runs it when `SELECT_ACTION_VALUE` is chosen. */
  action?: SelectAction;
  /** A line under the list, such as why it's short. */
  footer?: string;
};

/** The shared dropdown list, reused by compact selects such as `ChipSelect`. */
export function SelectOptions({ options, action, footer }: SelectOptionsProps) {
  return (
    <Select.Portal>
      <Select.Positioner
        className="select-positioner"
        sideOffset={6}
        align="start"
        alignItemWithTrigger={false}
      >
        <Select.Popup className="select-popup">
          <Select.List>
            {optionRuns(options).map(({ group, items }) =>
              group ? (
                <Select.Group key={group} className="select-group">
                  <Select.GroupLabel className="select-group-label">
                    {group}
                  </Select.GroupLabel>
                  {items.map((option) => (
                    <SelectItem key={option.value} option={option} />
                  ))}
                </Select.Group>
              ) : (
                items.map((option) => (
                  <SelectItem key={option.value} option={option} />
                ))
              ),
            )}
            {!options.length && !action && (
              <div className="select-empty">No options available</div>
            )}
            {action && (
              <>
                {options.length > 0 && (
                  <Select.Separator className="select-separator" />
                )}
                <Select.Item
                  value={SELECT_ACTION_VALUE}
                  className="select-item select-action"
                >
                  <span className="select-item-content">
                    {action.icon && (
                      <Icon
                        name={action.icon}
                        size={10}
                        className="select-worker-icon"
                      />
                    )}
                    <Select.ItemText>{action.label}</Select.ItemText>
                  </span>
                </Select.Item>
              </>
            )}
          </Select.List>
          {footer && <p className="select-footer">{footer}</p>}
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  );
}

/** Shared styling; Base UI owns positioning, dismissal, focus, and keyboard input. */
export function SelectField(
  props: SelectFieldProps & {
    value: string;
    onValueChange: (value: string) => void;
  },
) {
  if (props.searchable) return <LookupField {...props} />;

  const value =
    props.value === "" && !props.options.some((option) => option.value === "")
      ? null
      : props.value;

  return (
    <Select.Root
      items={props.options}
      value={value}
      name={props.name}
      disabled={props.disabled || props.loading}
      onValueChange={(next) => props.onValueChange(next ?? "")}
    >
      <SelectTrigger {...props} />
      <SelectOptions options={props.options} footer={props.footer} />
    </Select.Root>
  );
}

export function MultiSelectField(
  props: SelectFieldProps & {
    value: string[];
    onValueChange: (value: string[]) => void;
  },
) {
  if (props.searchable) return <LookupField {...props} multiple />;

  return (
    <Select.Root<string, true>
      multiple
      items={props.options}
      value={props.value}
      name={props.name}
      disabled={props.disabled || props.loading}
      onValueChange={props.onValueChange}
    >
      <SelectTrigger {...props} />
      <SelectOptions options={props.options} />
    </Select.Root>
  );
}
