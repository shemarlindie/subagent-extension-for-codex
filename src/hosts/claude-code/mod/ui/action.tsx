import type { RenderSurface } from "claude-code";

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
  /** Mutes the label or icon on a plain button. */
  quiet?: boolean;
  /** A picture before a quiet action's label. */
  icon?: IconName;
  iconSize?: number;
  hotkey?: string;
  onPress: (surface: RenderSurface) => unknown;
};

/** The mod handles disabled presses and reports errors for every kind of button. */
export function actionPress(
  onPress: ActionProps["onPress"],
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
  hotkey,
  onPress,
}: ActionProps) {
  return (
    <Button
      key={id}
      label={label}
      {...(hotkey && !disabled ? { hotkey } : {})}
      {...(primary && !disabled ? { variant: "primary" } : {})}
      {...(quiet ? { plain: true } : {})}
      {...(quiet || disabled ? { dimColor: true } : {})}
      onPress={actionPress(onPress, disabled)}
    >
      {icon && (
        <Box paddingX="xs" paddingY="xs">
          <Marked mark={<Icon name={icon} size={iconSize} dim />}>
            <Text dimColor>{label}</Text>
          </Marked>
        </Box>
      )}
    </Button>
  );
}

type IconActionProps = Pick<
  ActionProps,
  "id" | "label" | "disabled" | "onPress" | "quiet" | "iconSize"
> & {
  icon: IconName;
  /** A muted icon that fits within a line of supporting text. */
  inline?: boolean;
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
  iconSize,
  label,
  quiet,
  inline,
  text,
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
        {...(inline ? {} : { paddingX: "xs", paddingY: "xs" })}
        columnGap={0.5}
        alignItems="center"
      >
        <Icon name={icon} size={iconSize} dim={quiet || inline || disabled} />
        {text && (
          <Text tabular dimColor={Boolean(disabled)}>
            {text}
          </Text>
        )}
      </Box>
    </Button>
  );
}
