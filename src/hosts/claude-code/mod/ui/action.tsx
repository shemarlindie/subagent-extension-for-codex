import type { Surface } from "claude-code";

import { Box, Button, Text } from "./elements.ts";
import { Icon, type IconName } from "./icon.tsx";
import { Marked } from "./marked.tsx";
import { view } from "./view.ts";

export type ActionProps = {
  /** Identifies the button among its siblings and across drawings. */
  id: string;
  label: string;
  /** Dims the button and ignores presses, since the engine has no disabled state. */
  disabled?: boolean;
  primary?: boolean;
  /** Draws muted text without a button's shape. */
  quiet?: boolean;
  /** A picture before a quiet action's label. */
  icon?: IconName;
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
  icon,
  hotkey,
  onPress,
}: ActionProps) {
  const { controller } = view();

  return (
    <Button
      key={id}
      label={label}
      {...(hotkey && !disabled ? { hotkey } : {})}
      {...(primary && !disabled ? { variant: "primary" } : {})}
      {...(quiet ? { plain: true } : {})}
      {...(quiet || disabled ? { dimColor: true } : {})}
      onPress={({ surface }) => {
        if (disabled) return;

        controller.run(async () => {
          await onPress(surface);
        });
      }}
    >
      {icon && (
        <Box paddingX="xs" paddingY="xs">
          <Marked mark={<Icon name={icon} dim />}>
            <Text dimColor>{label}</Text>
          </Marked>
        </Box>
      )}
    </Button>
  );
}

type IconActionProps = Pick<
  ActionProps,
  "id" | "label" | "disabled" | "onPress"
> & {
  icon: IconName;
  /** A few characters after the picture, such as a count. */
  text?: string;
};

/**
 * A button that shows a picture, and maybe a count. Its label names it for
 * assistive tools.
 */
export function IconAction({
  id,
  icon,
  label,
  text,
  disabled,
  onPress,
}: IconActionProps) {
  const { controller } = view();

  return (
    <Button
      key={id}
      label={label}
      plain
      onPress={({ surface }) => {
        if (disabled) return;

        controller.run(async () => {
          await onPress(surface);
        });
      }}
    >
      <Box paddingX="xs" paddingY="xs" columnGap={0.5} alignItems="center">
        <Icon name={icon} dim />
        {text && <Text tabular>{text}</Text>}
      </Box>
    </Button>
  );
}
