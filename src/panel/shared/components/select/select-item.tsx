import { Combobox } from "@base-ui/react/combobox";
import { Select } from "@base-ui/react/select";

import { Chevron } from "../chevron.tsx";
import { Icon } from "../icons/icons.tsx";
import type { SelectOption } from "./select-field.tsx";

/** A selectable value or a trailing command in either popup. */
export function SelectItem({
  option,
  action,
  searchable,
}: {
  option: SelectOption;
  action?: boolean;
  searchable?: boolean;
}) {
  const { Item, ItemIndicator } = searchable ? Combobox : Select;
  const Label = searchable ? "span" : Select.ItemText;

  return (
    <Item
      value={option.value}
      data-nested={option.nested ? "" : undefined}
      data-expanded={option.disclosure?.expanded}
      aria-description={
        option.disclosure &&
        (option.disclosure.expanded ? "Collapse" : "Expand")
      }
      disabled={option.disabled}
      className={action ? "select-item select-action" : "select-item"}
    >
      <span className="select-item-content">
        {option.disclosure && <Chevron size={10} />}
        {option.icon && (
          <Icon name={option.icon} size={10} className="select-worker-icon" />
        )}
        <span className="select-item-text">
          <Label>{option.label}</Label>
          {option.description && (
            <span className="select-item-description">
              {option.description}
            </span>
          )}
        </span>
      </span>
      {!action && (
        <ItemIndicator className="select-check" aria-hidden="true">
          ✓
        </ItemIndicator>
      )}
    </Item>
  );
}
