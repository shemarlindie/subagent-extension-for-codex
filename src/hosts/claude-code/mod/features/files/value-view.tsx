import type { RenderElement } from "claude-code";
import { structuredPatch } from "diff";

import { scalarText } from "../../../../../core/shared/text.ts";
import {
  fieldText,
  isCodeField,
  isEncodedField,
  MAX_VALUE_DEPTH,
  valueLabel,
} from "../../../../../panel/features/tasks/shared/value-text.ts";
import { Bullet } from "../../ui/bullet.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box, Code, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";

/** The columns short fields' labels take, so their values line up. */
const LABEL_COLUMNS = 12;

const isNested = (value: unknown) =>
  typeof value === "object" && value !== null && Object.keys(value).length > 0;

type FieldRowProps = { parent: object; name: string; depth: number };

/**
 * A diff field as a diff, or an edit or output field as code highlighted in
 * the language of the sibling file path.
 */
function CodeField({ parent, name }: Omit<FieldRowProps, "depth">) {
  const fields = parent as Record<string, unknown>;
  const source = String(fields[name]);
  const path = typeof fields.file_path === "string" ? fields.file_path : "";
  if (name === "diff") return <Code source={source} format="diff" />;

  return <Code source={source} {...(path ? { path } : {})} />;
}

/** An edit's replaced and new text as one unified diff, or nothing for another value. */
function editPatch(fields: Record<string, unknown>) {
  const { old_string: before, new_string: after } = fields;
  if (typeof before !== "string" || typeof after !== "string") return;

  // Ending both with a newline leaves out the "No newline" marker.
  return structuredPatch("", "", `${before}\n`, `${after}\n`, "", "")
    .hunks.map(
      ({ oldStart, oldLines, newStart, newLines, lines }) =>
        `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@\n${lines.join("\n")}`,
    )
    .join("\n");
}

/** One labeled field, with nested or multiline values below the label. */
function FieldRow({ parent, name, depth }: FieldRowProps) {
  const value = (parent as Record<string, unknown>)[name];
  const label = <Help>{valueLabel(name)}</Help>;

  const encoded = isEncodedField(parent, name);
  const nested = isNested(value);

  const multiline = typeof value === "string" && value.includes("\n");

  if (name === "command" && typeof value === "string") {
    return <CommandLine label={valueLabel(name)} command={value} />;
  }

  if (typeof value === "string" && isCodeField(name) && !encoded) {
    return (
      <Box flexDirection="column" gap={0.2}>
        {label}
        <CodeField parent={parent} name={name} />
      </Box>
    );
  }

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

  const fields = value as Record<string, unknown>;
  const patch = editPatch(fields);

  // An edit's two strings read as one diff.
  const names = Object.keys(value).filter(
    (name) =>
      fields[name] !== undefined &&
      !(
        patch !== undefined &&
        (name === "old_string" || name === "new_string")
      ),
  );

  return (
    <Box flexDirection="column" gap={0.2}>
      {names.map((name) => (
        <FieldRow parent={value} name={name} depth={depth} />
      ))}
      {patch !== undefined && (
        <Box flexDirection="column" gap={0.2}>
          <Help>Change</Help>
          <Code source={patch} format="diff" />
        </Box>
      )}
    </Box>
  );
}
