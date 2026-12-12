import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";

type SectionProps = { title: string; children?: RenderChildren };

/** A titled part of a page. */
export const Section = ({ title, children }: SectionProps) => (
  <Box flexDirection="column" gap="sm">
    <Text weight="semibold">{title}</Text>
    {children}
  </Box>
);
