import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";

/** The width the labels take, so values line up. */
const LABEL_WIDTH = "34%";

type FactRowProps = { label: string; children?: RenderChildren };

/** One label, with what it names beside it. */
export const FactRow = ({ label, children }: FactRowProps) => (
  <Box columnGap="sm" alignItems="flex-start">
    <Box width={LABEL_WIDTH} flexShrink={0}>
      <Help>{label}</Help>
    </Box>
    <Box flexDirection="column" flexGrow={1} flexShrink={1}>
      {children}
    </Box>
  </Box>
);

export type Fact = {
  label: string;
  value: string;
  /** What the value means, below it. */
  note?: string | undefined;
  warning?: boolean | undefined;
};

/** Labeled values in two columns. */
export const Facts = ({ facts }: { facts: Fact[] }) => (
  <Box flexDirection="column" gap="xs">
    {facts.map(({ label, value, note, warning }) => (
      <FactRow label={label}>
        <Text size="footnote" {...(warning ? { color: "warning" } : {})}>
          {value}
        </Text>
        {note && <Help>{note}</Help>}
      </FactRow>
    ))}
  </Box>
);
