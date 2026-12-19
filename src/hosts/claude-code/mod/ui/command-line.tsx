import { CodeBox } from "./code-box.tsx";
import { CopyButton } from "./copy-button.tsx";
import { Box } from "./elements.ts";
import { Help } from "./feedback.tsx";

type CommandLineProps = { label: string; command: string };

/** A labeled shell command to copy. */
export function CommandLine({ label, command }: CommandLineProps) {
  return (
    <Box flexDirection="column" gap={0.2}>
      <Help>{label}</Help>
      <CodeBox text={command}>
        <CopyButton
          id={`copy-${command}`}
          text={command}
          label="Copy command"
        />
      </CodeBox>
    </Box>
  );
}
