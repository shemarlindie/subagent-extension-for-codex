import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { Marked } from "./marked.tsx";
import { RowButton } from "./row-button.tsx";

type OptionProps = {
  id: string;
  label: string;
  /** What choosing it does, below the label. */
  help?: string | undefined;
  checked: boolean;
  disabled?: boolean;
  /** Draws a mark for a choice of one among several. */
  radio?: boolean;
  onPress: () => void;
};

/** A choice with a mark that shows whether it is on. All of it can be pressed. */
export function Option({
  id,
  label,
  help,
  checked,
  disabled = false,
  radio = false,
  onPress,
}: OptionProps) {
  const [on, off] = radio
    ? ["selected", "not selected"]
    : ["checked", "unchecked"];

  const icon: IconName = `${radio ? "radio" : "checkbox"}-${checked ? "on" : "off"}`;

  return (
    <RowButton
      id={id}
      label={`${label}, ${checked ? on : off}`}
      disabled={disabled}
      onPress={onPress}
    >
      <Marked lines mark={<Icon name={icon} dim={disabled} />}>
        <Box flexDirection="column" flexShrink={1}>
          <Text dimColor={disabled}>{label}</Text>
          {help && <Help>{help}</Help>}
        </Box>
      </Marked>
    </RowButton>
  );
}

type CheckboxProps = Omit<OptionProps, "onPress" | "radio"> & {
  onChange: (checked: boolean) => void;
};

/** A selectable row or an explicit confirmation. Use Switch for settings. */
export const Checkbox = ({
  id,
  checked,
  onChange,
  ...props
}: CheckboxProps) => (
  <Option
    {...props}
    id={`toggle-${id}`}
    checked={checked}
    onPress={() => onChange(!checked)}
  />
);
