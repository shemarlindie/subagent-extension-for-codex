import { Box, Text } from "./elements.ts";
import { Icon, type IconName } from "./icon.tsx";
import { RowButton } from "./row-button.tsx";

type NavRowProps = {
  id: string;
  label: string;
  icon?: IconName;
  subtitle?: string;
  detail?: string;
  disabled?: boolean;
  onPress: () => unknown;
};

/** A destination with a short preview and an optional count. */
export function NavRow({
  id,
  label,
  icon,
  subtitle,
  detail,
  disabled,
  onPress,
}: NavRowProps) {
  return (
    <RowButton id={id} label={label} disabled={disabled} onPress={onPress}>
      {icon && <Icon name={icon} dim />}
      <Box flexGrow={1} flexShrink={1} flexDirection="column">
        <Text weight="medium" wrap="truncate-end" dimColor={disabled}>
          {label}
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
      <Icon name="closed" size={13} dim />
    </RowButton>
  );
}
