import type { RenderSurface } from "claude-code";

import { Box, Button, Text } from "./elements.ts";
import { Icon, warningColor, type IconName } from "./icon.tsx";
import { isTerminal, view } from "./view.ts";

export type PressProps = {
  /** Identifies the button among its siblings and across drawings. */
  id: string;
  label: string;
  /** Dims the button and ignores presses, since the engine has no disabled state. */
  disabled?: boolean;
  onPress: (surface: RenderSurface) => unknown;
};

export type ActionProps = PressProps & {
  primary?: boolean;
  /** Mutes the label or icon on a plain button. */
  quiet?: boolean;
  /** A picture before a quiet action's label. */
  icon?: IconName;
  iconSize?: number;
};

/** The mod handles disabled presses and reports errors for every kind of button. */
export function actionPress(
  onPress: PressProps["onPress"],
  disabled?: boolean,
) {
  return view().controller.handle(
    async ({ surface }: { surface: RenderSurface }) => {
      if (!disabled) await onPress(surface);
    },
  );
}

/** A labeled button. Failures show in the panel's error line. */
export function Action({
  id,
  label,
  disabled,
  primary,
  quiet,
  icon,
  iconSize,
  onPress,
}: ActionProps) {
  return (
    <Button
      key={id}
      label={label}
      {...(primary && !disabled ? { variant: "primary" } : {})}
      {...(quiet ? { plain: true } : {})}
      {...(quiet || disabled ? { dimColor: true } : {})}
      onPress={actionPress(onPress, disabled)}
    >
      {(icon || (quiet && view().surface === "desktop")) && (
        <Box alignItems="center" columnGap={1} paddingX="xs" paddingY={0.4}>
          {icon && <Icon name={icon} size={iconSize} dim />}
          <Text dimColor>{label}</Text>
        </Box>
      )}
    </Button>
  );
}

/**
 * The app's hover shape, a little stronger so it stands out beside a hovered
 * button. The gray suits both themes. The border gives the fill round corners,
 * and the padding makes up for its width.
 */
const SELECTED = {
  backgroundColor: "rgba(149, 149, 149, 0.26)",
  borderStyle: "round",
  borderColor: "rgba(0, 0, 0, 0)",
  paddingX: 0.595,
  paddingY: 0.5,
};

type IconActionProps = PressProps & {
  quiet?: boolean;
  iconSize?: number;
  icon: IconName;
  /** A few characters after the picture, such as a count. */
  text?: string;
  /** Fills a button whose controls are showing. Graphical surfaces only. */
  selected?: boolean;
  /** Draws it in amber, for something waiting on the user. */
  warning?: boolean;
};

/**
 * A button that shows a picture, and maybe a count. Its label names it for
 * assistive tools.
 */
export function IconAction({
  id,
  icon,
  iconSize,
  label,
  quiet,
  text,
  selected,
  warning,
  disabled,
  onPress,
}: IconActionProps) {
  return (
    <Button
      key={id}
      label={label}
      plain
      onPress={actionPress(onPress, disabled)}
    >
      <Box
        paddingX="xs"
        paddingY="xs"
        columnGap={0.5}
        alignItems="center"
        {...(selected && !isTerminal() ? SELECTED : {})}
      >
        <Icon
          name={icon}
          size={iconSize}
          dim={quiet || disabled}
          warning={warning}
        />
        {text && (
          <Text
            tabular
            dimColor={Boolean(disabled)}
            color={warning ? warningColor() : undefined}
          >
            {text}
          </Text>
        )}
      </Box>
    </Button>
  );
}
