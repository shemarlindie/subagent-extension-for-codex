import { z } from "zod";

import {
  redactText,
  sensitiveField,
} from "../../../../core/service/platform/logging/redaction.ts";
import {
  EVENT_EXCERPT_CHARS,
  replyExcerpt,
} from "../../../../core/shared/tasks/conversation/reply.ts";
import type { NativeItem } from "../runtime/native-history.ts";

const omittedField = (key: string) =>
  sensitiveField(key) ||
  /^(?:_meta|data|blob|base64|content|headers)$/i.test(key);

/** Recognize JSON containers without mistaking a diagnostic prefix for a result. */
function jsonContainer(text: string) {
  return (
    /^\s*[[{]/.test(text) &&
    !/^\s*(?:\[[\w .:-]+\]|\{[\w.-]+\})\s+[A-Za-z]/.test(text)
  );
}

/** A prose prefix can introduce a serialized object or inline binary content. */
function plainText(text: string) {
  const redacted = redactText(text);
  const opaque = redacted.search(/\{\s*\\?["']|\bdata:[^\s,]*;base64,/i);

  return opaque < 0 ? redacted : redacted.slice(0, opaque) + "[omitted]";
}

const dataUri = /^\s*data:/i;

// Node 24 exposes a primitive value's source text. TypeScript does not declare it yet.
const parseWithSource = JSON.parse as (
  text: string,
  reviver: (
    key: string,
    value: unknown,
    context: { source: string },
  ) => unknown,
) => unknown;

const exactJson = JSON as JSON & { rawJSON(text: string): unknown };

function scalarText(value: string) {
  return jsonContainer(value) || dataUri.test(value)
    ? "[omitted]"
    : plainText(value);
}

/** Serialized structure opens a container with a string, object or array. */
const structured = /^\s*[[{]\s*["[{]/;

/**
 * Judge large or cut-off text by its opening characters alone. Structure is
 * omitted, and diagnostic prose that starts with a bracket stays readable.
 */
const unparsedText = (text: string) =>
  structured.test(text) ? "[omitted]" : plainText(text);

/** Apply field redaction to small JSON results. Keep ordinary error prose readable. */
function resultText(text: string) {
  if (dataUri.test(text)) return "[omitted]";
  if (!jsonContainer(text)) return plainText(text);

  // Redacting each value of a large result costs more than its excerpt is worth.
  if (text.length > EVENT_EXCERPT_CHARS) return unparsedText(text);

  try {
    return JSON.stringify(
      parseWithSource(text, (key, value, { source }) => {
        if (omittedField(key) || redactText(key) !== key) return undefined;
        if (typeof value === "string") return scalarText(value);

        // Keep identifiers beyond double precision exactly as written.
        return typeof value === "number" ? exactJson.rawJSON(source) : value;
      }),
    );
  } catch {
    return unparsedText(text);
  }
}

/**
 * Containers and long text can't fit an excerpt. The client has already rounded
 * integers beyond double precision, so they would show the wrong value.
 */
const skippedArgument = (arg: unknown) =>
  (arg !== null && typeof arg === "object") ||
  (typeof arg === "string" && arg.length > EVENT_EXCERPT_CHARS) ||
  (Number.isInteger(arg) && !Number.isSafeInteger(arg));

/** Keep small scalar arguments. Opaque containers and oversized values stay in native history. */
function argumentsForActivity(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const fields: [string, unknown][] = [];
  let size = 2;

  for (const [key, arg] of Object.entries(value)) {
    if (omittedField(key) || skippedArgument(arg)) continue;

    const entry: [string, unknown] = [
      redactText(key),
      typeof arg === "string" ? scalarText(arg) : arg,
    ];

    // Skip an entry that does not fit so later short arguments still can.
    const entrySize = JSON.stringify(entry).length;
    if (size + entrySize > EVENT_EXCERPT_CHARS) continue;
    size += entrySize;
    fields.push(entry);
  }

  return fields.length ? Object.fromEntries(fields) : undefined;
}

export function mcpTool(item: NativeItem) {
  const name = [item.server, item.tool]
    .filter((part): part is string => typeof part === "string" && !!part)
    .join("/");

  const input = argumentsForActivity(item.arguments);

  return {
    id: item.id,
    name: replyExcerpt(redactText(name)) || "MCP tool",
    ...(input && { input }),
  };
}

const errorMessage = z.object({ message: z.string() });
const resultBlocks = z.object({ content: z.array(z.unknown()) });
const textBlock = z.object({ type: z.literal("text"), text: z.string() });

/** Tool failures can return ordinary result blocks or a protocol error message. */
export function mcpResult(item: NativeItem) {
  const message = errorMessage.safeParse(item.error).data?.message;
  let content = message ? resultText(message) : "";

  if (!content) {
    for (const block of resultBlocks.safeParse(item.result).data?.content ??
      []) {
      const text = textBlock.safeParse(block).data?.text;
      if (!text?.trim()) continue;
      content += (content ? "\n" : "") + resultText(text);
      if (content.length > EVENT_EXCERPT_CHARS) break;
    }
  }

  return content
    ? { preview: "text" as const, content: replyExcerpt(content) }
    : {};
}
