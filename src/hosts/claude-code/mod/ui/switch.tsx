import type { RenderChildren } from "claude-code";

import { Box, Button, Text } from "./elements.ts";
import { Icon } from "./icon.tsx";
import { Labeled } from "./labeled.tsx";
import { isTerminal, view } from "./view.ts";

type SwitchProps = {
  id: string;
  label: string;
  help?: RenderChildren;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  /** A control the switch turns on, beside it. */
  children?: RenderChildren;
};

/** A setting that is on or off. */
export const Switch = ({
  id,
  label,
  help,
  checked,
  disabled = false,
  onChange,
  children,
}: SwitchProps) => (
  <Labeled label={label} help={help} inline>
    {children}
    <Button
      key={`toggle-${id}`}
      label={label + (checked ? ", on" : ", off")}
      plain
      onPress={() => {
        if (!disabled) onChange(!checked);
      }}
    >
      {isTerminal() || view().surface === "desktop" ? (
        <Box paddingX="xs" paddingY="xs">
          <Icon
            name={checked ? "switch-on" : "switch-off"}
            dim={disabled || !checked}
          />
        </Box>
      ) : (
        <Text dimColor={disabled}>{checked ? "On" : "Off"}</Text>
      )}
    </Button>
  </Labeled>
);
