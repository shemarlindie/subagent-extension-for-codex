import type { RenderChildren } from "claude-code";

import type { PressProps } from "./action.tsx";
import { Bar, type BarPart } from "./bar.tsx";
import { Box, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { PageChevron } from "./page-chevron.tsx";
import { RowButton, rowInset } from "./row-button.tsx";
import { isTerminal } from "./view.ts";

type MeterProps = PressProps & {
  /** The figure beside the label, such as "4 of 7". */
  detail: string;
  parts: BarPart[];
  /** Separates the bar's parts. */
  gaps?: boolean;
  /** What the bar says to a reader that can't see it. */
  alt: string;
  /** Shown below the bar. */
  children?: RenderChildren;
};

/**
 * A row that opens a page, with a bar below it. Claude Code draws nothing for
 * a bar inside a button, so the bar sits outside the row. The terminal has no
 * `Svg`, so there the row's figure stands alone.
 */
export function Meter({
  detail,
  parts,
  gaps,
  alt,
  children,
  ...button
}: MeterProps) {
  return (
    <Box flexDirection="column">
      <RowButton {...button} label={`${button.label}, ${alt}`}>
        <Box flexGrow={1} flexShrink={1}>
          <Text wrap="truncate-end">{button.label}</Text>
        </Box>
        <Box flexShrink={0}>
          <Help>{detail}</Help>
        </Box>
        <PageChevron />
      </RowButton>
      {(!isTerminal() || children) && (
        <Box flexDirection="column" gap="xs" paddingX={rowInset()}>
          {!isTerminal() && <Bar parts={parts} gaps={gaps} alt={alt} />}
          {children}
        </Box>
      )}
    </Box>
  );
}
