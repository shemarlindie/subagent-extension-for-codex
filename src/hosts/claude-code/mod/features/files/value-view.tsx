import type { RenderElement } from "claude-code";

import { scalarText } from "../../../../../core/shared/text.ts";
import {
  fieldText,
  isCodeField,
  isEncodedField,
  MAX_VALUE_DEPTH,
  valueLabel,
} from "../../../../../panel/features/tasks/shared/value-text.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";

const isNested = (value: unknown) =>
  typeof value === "object" && value !== null && Object.keys(value).length > 0;

type FieldRowProps = { parent: object; name: string; depth: number };

/** One labeled field, with nested or multiline values below the label. */
function FieldRow({ parent, name, depth }: FieldRowProps) {
  const value = (parent as Record<string, unknown>)[name];
  const label = <Text dimColor>{valueLabel(name)}</Text>;

  if (isEncodedField(parent, name)) {
    return (
      <Box columnGap={1}>
        {label}
        <Help>Encoded content</Help>
      </Box>
    );
  }

  const text = fieldText(name, value);

  if (
    isNested(value) ||
    (typeof value === "string" && (isCodeField(name) || value.includes("\n")))
  ) {
    return (
      <Box flexDirection="column">
        {label}
        <Box paddingLeft={2} flexDirection="column">
          <ValueView value={value} depth={depth + 1} />
        </Box>
      </Box>
    );
  }

  return (
    <Box columnGap={1}>
      {label}
      {text === undefined ? (
        <ValueView value={value} depth={depth + 1} />
      ) : (
        <Text>{text}</Text>
      )}
    </Box>
  );
}

type ValueViewProps = { value: unknown; depth?: number };

/** Provider data, such as a tool's input, as labeled values. */
export function ValueView({
  value,
  depth = 0,
}: ValueViewProps): RenderElement | null {
  if (value === undefined) return null;
  if (value === null) return <Help>None</Help>;
  if (typeof value === "boolean") return <Text>{value ? "Yes" : "No"}</Text>;
  if (typeof value !== "object") return <Text>{scalarText(value)}</Text>;
  if (depth > MAX_VALUE_DEPTH) return <Help>Nested content omitted</Help>;

  if (Array.isArray(value)) {
    if (!value.length) return <Help>None</Help>;

    return (
      <Box flexDirection="column">
        {value.map((item: unknown) => (
          <Box columnGap={1}>
            <Text dimColor>•</Text>
            <ValueView value={item} depth={depth + 1} />
          </Box>
        ))}
      </Box>
    );
  }

  const names = Object.keys(value).filter(
    (name) => (value as Record<string, unknown>)[name] !== undefined,
  );

  return (
    <Box flexDirection="column">
      {names.map((name) => (
        <FieldRow parent={value} name={name} depth={depth} />
      ))}
    </Box>
  );
}
