import { Bar, type BarPart } from "./bar.tsx";
import { Box, Progress, Text } from "./elements.ts";
import { Help } from "./feedback.tsx";
import { isTerminal } from "./view.ts";

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/** A share used of a limit, from 0 to 1, as the bar's filled and empty parts. */
export function levelParts(value: number, warning = false): BarPart[] {
  const used = clamp(value);

  return [
    { size: used, tone: warning ? "warning" : "done" },
    { size: 1 - used, tone: "later" },
  ];
}

type LevelProps = {
  label: string;
  /** The share used, from 0 to 1. */
  value: number;
  /** The figure beside the label, such as "16% used". */
  valueText: string;
  warning?: boolean;
};

/**
 * A labeled share of a limit, in the bar the rest of the pane uses. The
 * terminal has no `Svg`, so it keeps Claude Code's own `Progress`.
 */
export function Level({ label, value, valueText, warning }: LevelProps) {
  if (isTerminal()) {
    return (
      <Progress
        label={label}
        value={clamp(value)}
        valueText={valueText}
        {...(warning ? { color: "warning" } : {})}
      />
    );
  }

  return (
    <Box flexDirection="column" gap={0.3}>
      <Text>
        {label} <Help>{valueText}</Help>
      </Text>
      <Bar alt={`${label}, ${valueText}`} parts={levelParts(value, warning)} />
    </Box>
  );
}
