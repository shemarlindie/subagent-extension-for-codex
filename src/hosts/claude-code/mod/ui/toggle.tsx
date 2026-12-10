import { Box, Button, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

type ToggleProps = {
  id: string;
  label: string;
  /** What turning it on does, below the label. */
  help?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

/** A choice that is on or off. */
export function Toggle({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: ToggleProps) {
  const text = `${checked ? "[x]" : "[ ]"} ${label}`;

  return (
    <Box flexDirection="column">
      {disabled ? (
        <Text dimColor>{text}</Text>
      ) : (
        <Button
          key={`toggle-${id}`}
          label={text}
          plain
          onPress={() => onChange(!checked)}
        />
      )}
      {help && (
        <Box paddingLeft={4}>
          <Help>{help}</Help>
        </Box>
      )}
    </Box>
  );
}
