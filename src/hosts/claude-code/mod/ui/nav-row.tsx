import type { PressProps } from "./action.tsx";
import { Box, Text } from "./elements.ts";
import { Icon, type IconName } from "./icon.tsx";
import { RowButton } from "./row-button.tsx";

type NavRowProps = PressProps & {
  icon?: IconName;
  subtitle?: string;
  detail?: string;
  /** Performs the action here instead of opening another page. */
  immediate?: boolean;
};

/** A destination with a short preview and an optional count. */
export function NavRow({
  icon,
  subtitle,
  detail,
  immediate,
  ...button
}: NavRowProps) {
  return (
    <RowButton {...button}>
      {icon && <Icon name={icon} dim />}
      <Box flexGrow={1} flexShrink={1} flexDirection="column">
        <Text weight="medium" wrap="truncate-end" dimColor={button.disabled}>
          {button.label}
        </Text>
        {subtitle && (
          <Text size="footnote" dimColor wrap="truncate-end">
            {subtitle}
          </Text>
        )}
      </Box>
      {detail && (
        <Box flexShrink={0}>
          <Text size="footnote" dimColor>
            {detail}
          </Text>
        </Box>
      )}
      {!immediate && <Icon name="closed" size={13} dim />}
    </RowButton>
  );
}
