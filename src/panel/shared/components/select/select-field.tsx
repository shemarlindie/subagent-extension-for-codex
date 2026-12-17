import { Select } from "@base-ui/react/select";
import type { ReactNode, Ref } from "react";

import type { IconName } from "../icons/icons.tsx";
import { LookupField } from "./lookup-field.tsx";
import { SelectItem } from "./select-item.tsx";
import { SelectTrigger } from "./select-trigger.tsx";

export type SelectOption = {
  value: string;
  label: string;
  /** Custom selected value when the menu label needs different formatting. */
  valueContent?: ReactNode;
  /** Secondary text shown under the label in the menu. */
  description?: string;
  /** Also show the secondary text under the label after selection. */
  showDescriptionInValue?: boolean;
  /** Optional leading icon for the menu option and selected value. */
  icon?: IconName;
  /** Listed but not choosable, with the reason in `description`. */
  disabled?: boolean;
  /** The heading the menu lists the option under. Ungrouped options lead. */
  group?: string;
  /** What search matches in place of `value`, such as a model ID without its provider tag. */
  searchValue?: string;
  /** Other words search matches from their start, such as a model's provider. */
  keywords?: string[];
  /** Searchable lists only. A disclosure toggles its nested options without selecting a value. */
  disclosure?: { expanded: boolean; toggle: () => void };
  nested?: "collapsed" | "expanded";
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
  /** Offer the search text as a value when the field supplies a label for it. */
  customValue?: {
    placeholder: string;
    label: (query: string) => string | undefined;
  };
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
            {/* Ungrouped options lead, then each group in order. */}
            {[...Map.groupBy(options, (option) => option.group ?? "")].map(
              ([group, items]) =>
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
                <SelectItem
                  option={{ ...action, value: SELECT_ACTION_VALUE }}
                  action
                />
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
