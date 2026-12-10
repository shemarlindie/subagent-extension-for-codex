import { Action } from "./action.tsx";
import { Box, Text } from "./elements.ts";
import { view } from "./view.ts";

/** A labeled command or path to copy. */
export function CommandLine({
  label,
  command,
}: {
  label: string;
  command: string;
}) {
  const { host } = view();

  return (
    <Box columnGap={1}>
      <Box flexShrink={0}>
        <Text dimColor>{label}</Text>
      </Box>
      <Box flexShrink={1}>
        <Text wrap="truncate-middle">{command}</Text>
      </Box>
      <Action
        id={`copy-${label}`}
        label="Copy"
        quiet
        onPress={(surface) => host.copy(command, surface)}
      />
    </Box>
  );
}
