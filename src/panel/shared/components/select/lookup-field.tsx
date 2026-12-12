import { Combobox } from "@base-ui/react/combobox";
import { useRef, useState, type ReactNode } from "react";

import { useAutoList } from "../motion/auto-list.ts";
import {
  matchesLookupOption,
  visibleLookupOptions,
} from "./lookup-matching.ts";
import {
  SELECT_ACTION_VALUE,
  type SelectAction,
  type SelectFieldProps,
  type SelectOption,
} from "./select-field.tsx";
import { SelectItem } from "./select-item.tsx";
import { SelectTrigger } from "./select-trigger.tsx";

type LookupFieldProps = SelectFieldProps & {
  value: string;
  onValueChange: (value: string) => void;
  /** Listed last, whatever the search, and run once the list closes. */
  action?: SelectAction;
  /** Replaces the field's trigger, such as with a chip. It renders a `Combobox.Trigger`. */
  trigger?: ReactNode;
};

/** Option values under a heading. The leading group, with no heading, holds ungrouped options. */
type LookupGroup = { value: string; items: string[] };

/** A single selection with a separate search input in its popup. */
export function LookupField(props: LookupFieldProps) {
  const [query, setQuery] = useState("");
  const optionByValue = new Map<string, SelectOption>();
  const label = props.customValue?.label(query);

  // Put an exact value first for Enter. A saved option replaces its temporary label.
  if (label) optionByValue.set(query, { value: query, label });
  for (const option of props.options) optionByValue.set(option.value, option);

  const [listRef] = useAutoList<HTMLDivElement>();
  const expandable = props.options.some((option) => option.disclosure);
  const { action } = props;
  const itemsLabel = props.itemsLabel ?? "options";

  const emptyMessage = props.options.length
    ? `No matching ${itemsLabel}`
    : `No ${itemsLabel} available`;

  const groups = lookupGroups(
    visibleLookupOptions([...optionByValue.values()], !!query.trim()),
  );

  const listed = action
    ? [...groups, { value: SELECT_ACTION_VALUE, items: [SELECT_ACTION_VALUE] }]
    : groups;

  // Like ChipSelect, the action waits for the list to close and return focus.
  const actionChosen = useRef(false);

  const choose = (
    value: string | null,
    details: Combobox.Root.ChangeEventDetails,
  ) => {
    const disclosure = value && optionByValue.get(value)?.disclosure;

    if (disclosure) {
      details.cancel();
      disclosure.toggle();

      return;
    }

    if (value === SELECT_ACTION_VALUE) actionChosen.current = true;
    else props.onValueChange(value ?? "");
  };

  const rootProps = {
    items: listed,
    name: props.name,
    disabled: props.disabled || props.loading,
    // Enter picks the first match without arrowing to it.
    autoHighlight: true,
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
      value={props.value === "" && !optionByValue.has("") ? null : props.value}
      onValueChange={choose}
      onInputValueChange={setQuery}
    >
      {props.trigger ?? <SelectTrigger {...props} searchable />}
      <Combobox.Portal>
        <Combobox.Positioner
          className="select-positioner"
          sideOffset={6}
          align="start"
        >
          <Combobox.Popup
            className="select-popup lookup-popup"
            data-expandable={expandable || undefined}
          >
            <Combobox.Input
              className="lookup-search"
              aria-label={`Search ${props.label.toLowerCase()}`}
              placeholder={props.customValue?.placeholder ?? "Search…"}
            />
            {action ? (
              <ActionLookupEmpty>{emptyMessage}</ActionLookupEmpty>
            ) : (
              <Combobox.Empty className="select-empty">
                {emptyMessage}
              </Combobox.Empty>
            )}
            <Combobox.List className="lookup-list">
              {(group: LookupGroup) => {
                if (group.value === SELECT_ACTION_VALUE && action) {
                  return (
                    // Pinned below the scrolling options so long lists keep it in view.
                    <div
                      key={group.value}
                      className="lookup-action"
                      role="presentation"
                    >
                      <Combobox.Separator className="select-separator" />
                      <SelectItem
                        option={{ ...action, value: SELECT_ACTION_VALUE }}
                        searchable
                        action
                      />
                    </div>
                  );
                }

                return (
                  <Combobox.Group
                    key={group.value}
                    ref={expandable && !group.value ? listRef : undefined}
                    items={group.items}
                    className="select-group"
                  >
                    {group.value && (
                      <Combobox.GroupLabel className="select-group-label">
                        {group.value}
                      </Combobox.GroupLabel>
                    )}
                    <Combobox.Collection>
                      {(value: string) => {
                        const option = optionByValue.get(value);

                        return (
                          option && (
                            <SelectItem
                              key={value}
                              option={option}
                              searchable
                            />
                          )
                        );
                      }}
                    </Combobox.Collection>
                  </Combobox.Group>
                );
              }}
            </Combobox.List>
            {props.footer && <p className="select-footer">{props.footer}</p>}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/**
 * Groups option values by heading, as `SelectOptions` lists them: ungrouped
 * options lead, then each group in order. Search hides groups with no matches.
 */
function lookupGroups(options: SelectOption[]): LookupGroup[] {
  const byGroup = Map.groupBy(options, (option) => option.group ?? "");

  return [...byGroup].map(([value, grouped]) => ({
    value,
    items: grouped.map((option) => option.value),
  }));
}

/**
 * Combobox.Empty counts the action as a match, so it never shows beside one.
 * This copies its polite status but counts only the options.
 */
function ActionLookupEmpty({ children }: { children: string }) {
  const empty = Combobox.useFilteredItems<LookupGroup>().every(
    (group) => group.value === SELECT_ACTION_VALUE,
  );

  return (
    <div className="select-empty" role="status" aria-live="polite" aria-atomic>
      {empty && children}
    </div>
  );
}
