import type { RenderChildren } from "claude-code";

import { Select } from "./elements.ts";
import { Labeled } from "./labeled.tsx";

type ChoiceProps = {
  /** Desktop uses the key as the menu's accessible name. */
  name?: string;
  label: string;
  help?: RenderChildren;
  value: string;
  /** Disabled options stay out of the menu unless one is chosen. */
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onSelect: (value: string) => void;
};

/** A labeled menu of options. */
export function Choice({
  name,
  label,
  help,
  value,
  options,
  onSelect,
}: ChoiceProps) {
  return (
    <Labeled label={label} help={help}>
      <Select
        key={name ?? label}
        value={value}
        options={options.filter(
          (option) => !option.disabled || option.value === value,
        )}
        onSelect={onSelect}
      />
    </Labeled>
  );
}
