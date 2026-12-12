import type { RenderChildren } from "claude-code";

import { Select, Text } from "./elements.ts";
import { Labeled } from "./labeled.tsx";

type ChoiceProps = {
  id: string;
  label: string;
  help?: RenderChildren;
  value: string;
  /** Disabled options stay out of the menu unless one is chosen. */
  options: readonly { value: string; label: string; disabled?: boolean }[];
  loading?: boolean;
  disabled?: boolean;
  onSelect: (value: string) => void;
  /** Other controls after the menu. */
  children?: RenderChildren;
};

/** A labeled menu of options, or its choice as text while it can't change. */
export function Choice({
  id,
  label,
  help,
  value,
  options,
  loading,
  disabled,
  onSelect,
  children,
}: ChoiceProps) {
  const chosen = options.find((option) => option.value === value);

  return (
    <Labeled label={label} help={help}>
      {loading || disabled ? (
        <Text dimColor>{loading ? "Loading…" : (chosen?.label ?? value)}</Text>
      ) : (
        <Select
          key={id}
          value={value}
          options={options.filter(
            (option) => !option.disabled || option.value === value,
          )}
          onSelect={onSelect}
        />
      )}
      {children}
    </Labeled>
  );
}
