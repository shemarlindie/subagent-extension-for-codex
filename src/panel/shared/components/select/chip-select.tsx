import { Combobox } from "@base-ui/react/combobox";
import { Select } from "@base-ui/react/select";
import { useEffect, useRef, type ReactNode } from "react";

import { Chevron } from "../chevron.tsx";
import { Icon, type IconName } from "../icons/icons.tsx";
import { LoadingSpinner } from "../loading-spinner/loading-spinner.tsx";
import { TooltipWrapper } from "../tooltip.tsx";
import { LookupField } from "./lookup-field.tsx";
import {
  SELECT_ACTION_VALUE,
  SelectOptions,
  type SelectAction,
  type SelectOption,
} from "./select-field.tsx";

type ChipOption = SelectOption & {
  /** Shorter text for the chip itself; the menu shows `label`. */
  chipLabel?: string;
  /** Optional formatting for the selected value and its tooltip. */
  chipContent?: ReactNode;
  tooltipContent?: ReactNode;
};

type ChipSelectProps = {
  id: string;
  /** What the chip chooses, such as "Model"; announced with the value. */
  label: string;
  options: ChipOption[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  loading?: boolean;
  /** Shown while no option is selected. */
  placeholder?: string;
  /** Explains a disabled chip, or adds detail to an enabled one. */
  tooltip?: string;
  /** A command listed after the options, such as "Add project…". It runs once the menu closes. */
  action?: SelectAction;
  /** A line under the menu's options. */
  footer?: string;
  /**
   * Shows only the selected option's icon. The label stays in the accessible
   * name and tooltip.
   */
  iconOnly?: boolean;
  /** Adds a search input to the menu, as in `LookupField`. */
  searchable?: boolean;
  /** Plural noun for a search's empty message, such as "models". */
  itemsLabel?: string;
};

/**
 * A compact, pill-shaped select for options beside an input, such as the
 * new-task composer's model and permission choices. Its menu matches
 * `SelectField`'s.
 */
export function ChipSelect({
  id,
  label,
  options,
  value,
  onValueChange,
  disabled = false,
  loading = false,
  placeholder = label,
  tooltip,
  action,
  footer,
  iconOnly = false,
  searchable = false,
  itemsLabel,
}: ChipSelectProps) {
  const selected = options.find((option) => option.value === value);

  // The action waits for the menu to close and return focus to the chip, so
  // a dialog it opens restores focus there.
  const actionChosen = useRef(false);

  // Works around a Base UI 1.9 bug fixed in mui/base-ui#5903. Remove this
  // guard after upgrading past 1.9.
  //
  // `committed` is the value Base UI holds until the latest render syncs.
  // When the options drop it, Base UI 1.9 resets the value, with reason
  // "none", even if this render's value is listed. The fix resets only a
  // value that isn't listed, and a chip passes an unlisted value as null, so
  // it never resets a chip. A closed chip's typeahead uses the same reason,
  // but starts from a listed value.
  const committed = useRef<string | null>(null);

  useEffect(() => {
    committed.current = selected ? value : null;
  });

  const choose = (
    next: string | null,
    { reason }: Select.Root.ChangeEventDetails,
  ) => {
    const last = committed.current;

    const reset =
      last !== null && !options.some((option) => option.value === last);

    if (reason === "none" && reset) return;
    if (next === SELECT_ACTION_VALUE) actionChosen.current = true;
    else onValueChange(next ?? "");
  };

  const closed = (open: boolean) => {
    if (open || !actionChosen.current) return;
    actionChosen.current = false;
    action?.onSelect();
  };

  const trigger = (
    <ChipSelectTrigger
      {...{ id, label, selected, placeholder, disabled, loading, tooltip }}
      {...{ iconOnly, searchable }}
    />
  );

  if (searchable) {
    return (
      <LookupField
        {...{ id, label, options, value, onValueChange, action, footer }}
        {...{ disabled, loading, itemsLabel, trigger }}
      />
    );
  }

  return (
    <Select.Root
      items={options}
      value={selected ? value : null}
      disabled={disabled || loading}
      onValueChange={choose}
      onOpenChangeComplete={closed}
    >
      {trigger}
      <SelectOptions options={options} action={action} footer={footer} />
    </Select.Root>
  );
}

type ChipSelectTriggerProps = Pick<
  ChipSelectProps,
  "id" | "label" | "tooltip"
> & {
  selected?: ChipOption;
  placeholder: string;
  disabled: boolean;
  loading: boolean;
  iconOnly: boolean;
  searchable: boolean;
};

/** The chip, named with its value, and its tooltip. */
function ChipSelectTrigger({
  id,
  label,
  selected,
  placeholder,
  disabled,
  loading,
  tooltip,
  iconOnly,
  searchable,
}: ChipSelectTriggerProps) {
  const text = selected ? (selected.chipLabel ?? selected.label) : placeholder;
  const name = `${label}: ${loading ? "loading" : text}`;

  // Only a disabled chip with an explanation needs a separate focus stop.
  const anchor =
    disabled && tooltip && !loading
      ? {
          role: "group",
          tabIndex: 0,
          "aria-label": name,
          "aria-description": tooltip,
        }
      : { "aria-label": undefined };

  const Trigger = searchable ? Combobox.Trigger : Select.Trigger;

  return (
    <TooltipWrapper
      label={tooltip ?? name}
      content={loading || tooltip ? undefined : selected?.tooltipContent}
    >
      <span className="chip-tooltip-anchor" {...anchor}>
        <Trigger
          id={id}
          className="chip-select"
          aria-label={name}
          aria-busy={loading || undefined}
          aria-description={tooltip}
          data-placeholder={selected ? undefined : ""}
          data-icon-only={iconOnly || undefined}
        >
          <ChipSelectValue
            icon={selected?.icon}
            text={loading ? label : (selected?.chipContent ?? text)}
            loading={loading}
            iconOnly={iconOnly}
          />
        </Trigger>
      </span>
    </TooltipWrapper>
  );
}

type ChipSelectValueProps = {
  icon?: IconName;
  text: ReactNode;
  loading: boolean;
  iconOnly: boolean;
};

/**
 * The chip's icon, text and caret. An icon-only chip keeps the spinner while
 * loading.
 */
function ChipSelectValue({
  icon,
  text,
  loading,
  iconOnly,
}: ChipSelectValueProps) {
  return (
    <>
      {icon && <Icon name={icon} size={10} className="chip-select-icon" />}
      {!iconOnly && <span className="chip-select-value">{text}</span>}
      {(!iconOnly || loading) && (
        <span className="chip-select-caret" aria-hidden="true">
          {loading ? <LoadingSpinner /> : <Chevron size={10} />}
        </span>
      )}
    </>
  );
}
