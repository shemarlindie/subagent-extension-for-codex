import { Combobox } from "@base-ui/react/combobox";
import { useRef, useState } from "react";

import { matchesLookupOption } from "./lookup-matching.ts";
import {
  SELECT_ACTION_VALUE,
  type SelectAction,
  type SelectFieldProps,
} from "./select-field.tsx";
import { SelectItem } from "./select-item.tsx";
import { SelectTrigger } from "./select-trigger.tsx";

type LookupFieldProps = SelectFieldProps & {
  value: string;
  onValueChange: (value: string) => void;
  /** Listed last, whatever the search, and run once the list closes. */
  action?: SelectAction;
};

/** A single selection with a separate search input in its popup. */
export function LookupField(props: LookupFieldProps) {
  const [query, setQuery] = useState("");

  const optionByValue = new Map(
    props.options.map((option) => [option.value, option]),
  );

  const { action } = props;
  const itemsLabel = props.itemsLabel ?? "options";

  const emptyMessage = props.options.length
    ? `No matching ${itemsLabel}`
    : `No ${itemsLabel} available`;

  const items = [...optionByValue.keys()];
  const listed = action ? [...items, SELECT_ACTION_VALUE] : items;

  // Like ChipSelect, the action waits for the list to close and return focus.
  const actionChosen = useRef(false);

  const choose = (value: string | null) => {
    if (value === SELECT_ACTION_VALUE) actionChosen.current = true;
    else props.onValueChange(value ?? "");
  };

  const rootProps = {
    items: listed,
    name: props.name,
    disabled: props.disabled || props.loading,
    inputValue: query,
    onInputValueChange: setQuery,
    onOpenChange: () => setQuery(""),
    onOpenChangeComplete: (open: boolean) => {
      if (open || !actionChosen.current) return;
      actionChosen.current = false;
      action?.onSelect();
    },
    itemToStringLabel: (value: string) =>
      value === SELECT_ACTION_VALUE
        ? (action?.label ?? value)
        : (optionByValue.get(value)?.label ?? value),
    filter: (value: string, search: string) =>
      value === SELECT_ACTION_VALUE ||
      matchesLookupOption(
        optionByValue.get(value) ?? { value, label: value },
        search,
      ),
  };

  return (
    <Combobox.Root<string>
      {...rootProps}
      value={props.value === "" && !items.includes("") ? null : props.value}
      onValueChange={choose}
    >
      <SelectTrigger {...props} searchable />
      <Combobox.Portal>
        <Combobox.Positioner
          className="select-positioner"
          sideOffset={6}
          align="start"
        >
          <Combobox.Popup className="select-popup lookup-popup">
            <Combobox.Input
              className="lookup-search"
              aria-label={`Search ${props.label.toLowerCase()}`}
              placeholder="Search…"
            />
            {action ? (
              <ActionLookupEmpty>{emptyMessage}</ActionLookupEmpty>
            ) : (
              <Combobox.Empty className="select-empty">
                {emptyMessage}
              </Combobox.Empty>
            )}
            <Combobox.List className="lookup-list">
              {(value: string) => {
                if (value === SELECT_ACTION_VALUE && action) {
                  return (
                    // Pinned below the scrolling options so long lists keep it in view.
                    <div
                      key={value}
                      className="lookup-action"
                      role="presentation"
                    >
                      <Combobox.Separator className="select-separator" />
                      <SelectItem
                        option={{ ...action, value }}
                        searchable
                        action
                      />
                    </div>
                  );
                }

                const option = optionByValue.get(value);

                return (
                  option && (
                    <SelectItem key={value} option={option} searchable />
                  )
                );
              }}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/**
 * Combobox.Empty counts the action as a match, so it never shows beside one.
 * This copies its polite status but counts only the options.
 */
function ActionLookupEmpty({ children }: { children: string }) {
  const empty = Combobox.useFilteredItems<string>().every(
    (value) => value === SELECT_ACTION_VALUE,
  );

  return (
    <div className="select-empty" role="status" aria-live="polite" aria-atomic>
      {empty && children}
    </div>
  );
}
