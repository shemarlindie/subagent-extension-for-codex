import { Box, Select, Text } from "./elements.ts";

type ChoiceProps = {
  id: string;
  label: string;
  value: string;
  /** Disabled options stay out of the menu unless one is chosen. */
  options: readonly { value: string; label: string; disabled?: boolean }[];
  loading?: boolean;
  disabled?: boolean;
  onSelect: (value: string) => void;
};

/** A labeled menu of options, or its choice as text while it can't change. */
export function Choice({
  id,
  label,
  value,
  options,
  loading,
  disabled,
  onSelect,
}: ChoiceProps) {
  const chosen = options.find((option) => option.value === value);

  if (loading || disabled) {
    return (
      <Box columnGap={1}>
        <Text dimColor>
          {label}: {loading ? "Loading…" : (chosen?.label ?? value)}
        </Text>
      </Box>
    );
  }

  return (
    <Select
      key={id}
      label={label}
      value={value}
      options={options.filter(
        (option) => !option.disabled || option.value === value,
      )}
      onSelect={onSelect}
    />
  );
}
