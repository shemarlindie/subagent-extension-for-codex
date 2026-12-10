import type { Surface } from "claude-code";

import { Button, Text } from "./elements.ts";
import { view } from "./view.ts";

export type ActionProps = {
  /** Identifies the button among its siblings and across drawings. */
  id: string;
  label: string;
  /** Draws the label without a button, since the engine has no disabled state. */
  disabled?: boolean;
  primary?: boolean;
  quiet?: boolean;
  hotkey?: string;
  onPress: (surface: Surface) => unknown;
};

/** A labeled button. Failures show in the panel's error line. */
export function Action({
  id,
  label,
  disabled,
  primary,
  quiet,
  hotkey,
  onPress,
}: ActionProps) {
  if (disabled) return <Text dimColor>{label}</Text>;
  const { controller } = view();

  return (
    <Button
      key={id}
      label={label}
      {...(hotkey ? { hotkey } : {})}
      {...(primary ? { variant: "primary" } : {})}
      {...(quiet ? { plain: true, dimColor: true } : {})}
      onPress={({ surface }) =>
        controller.run(async () => {
          await onPress(surface);
        })
      }
    />
  );
}
