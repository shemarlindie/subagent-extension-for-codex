import { IconAction } from "./action.tsx";
import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { view } from "./view.ts";

type CommandLineProps = { label: string; command: string };

/** A labeled command or path to copy. */
export function CommandLine({ label, command }: CommandLineProps) {
  const { host } = view();

  return (
    <Box columnGap="xs" alignItems="center">
      <Box flexShrink={0}>
        <Help>{label}</Help>
      </Box>
      <Box flexShrink={1}>
        <Text mono size="footnote" wrap="truncate-middle">
          {command}
        </Text>
      </Box>
      <IconAction
        id={`copy-${command}`}
        icon="copy"
        label={`Copy ${label}`}
        onPress={(surface) => host.copy(command, surface)}
      />
    </Box>
  );
}
