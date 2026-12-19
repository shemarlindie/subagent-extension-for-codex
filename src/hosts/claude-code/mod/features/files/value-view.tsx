import type { RenderElement } from "claude-code";

import { scalarText } from "../../../../../core/shared/text.ts";
import {
  fieldText,
  isCodeField,
  isEncodedField,
  MAX_VALUE_DEPTH,
  valueLabel,
} from "../../../../../panel/features/tasks/shared/value-text.ts";
import { Bullet } from "../../ui/bullet.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";

/** The columns short fields' labels take, so their values line up. */
const LABEL_COLUMNS = 12;

const isNested = (value: unknown) =>
  typeof value === "object" && value !== null && Object.keys(value).length > 0;

type FieldRowProps = { parent: object; name: string; depth: number };

/** One labeled field, with nested or multiline values below the label. */
function FieldRow({ parent, name, depth }: FieldRowProps) {
  const value = (parent as Record<string, unknown>)[name];
  const label = <Help>{valueLabel(name)}</Help>;

  const encoded = isEncodedField(parent, name);
  const nested = isNested(value);

  const multiline =
    typeof value === "string" && (isCodeField(name) || value.includes("\n"));

  if (nested || (!encoded && multiline)) {
    return (
      <Box flexDirection="column">
        {label}
        <Box flexDirection="column" paddingLeft={nested ? 2 : 0}>
          <ValueView value={value} depth={depth + 1} />
        </Box>
      </Box>
    );
  }

  const text = fieldText(name, value);

  const detail = () => {
    if (encoded) return <Help>Encoded content</Help>;
    if (text !== undefined) return <Text>{text}</Text>;

    return <ValueView value={value} depth={depth + 1} />;
  };

  return (
    <Box columnGap="sm" alignItems="flex-start">
      <Box width={LABEL_COLUMNS} flexShrink={0} paddingTop={0.2}>
        {label}
      </Box>
      <Box flexShrink={1}>{detail()}</Box>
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
          <Bullet>
            <ValueView value={item} depth={depth + 1} />
          </Bullet>
        ))}
      </Box>
    );
  }

  const names = Object.keys(value).filter(
    (name) => (value as Record<string, unknown>)[name] !== undefined,
  );

  return (
    <Box flexDirection="column" gap={0.2}>
      {names.map((name) => (
        <FieldRow parent={value} name={name} depth={depth} />
      ))}
    </Box>
  );
}
