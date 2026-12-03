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
  const opaque = redacted.search(/\{\s*\\?["']|\bdata:[\w.+/-]*;base64,/i);

  return opaque < 0 ? redacted : redacted.slice(0, opaque) + "[omitted]";
}

const dataUri = /^\s*data:/i;

function scalarText(value: string) {
  return jsonContainer(value) || dataUri.test(value)
    ? "[omitted]"
    : plainText(value);
}

/** Apply field redaction to small JSON results. Keep ordinary error prose readable. */
function resultText(text: string) {
  if (dataUri.test(text)) return "[omitted]";
  if (!jsonContainer(text)) return plainText(text);
  if (text.length > EVENT_EXCERPT_CHARS) return "[omitted]";

  try {
    return JSON.stringify(JSON.parse(text), (key, value: unknown) => {
      if (omittedField(key) || redactText(key) !== key) return undefined;

      return typeof value === "string" ? scalarText(value) : value;
    });
  } catch {
    return "[omitted]";
  }
}

/** Keep small scalar arguments. Opaque containers and oversized values stay in native history. */
function argumentsForActivity(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const fields: [string, unknown][] = [];
  let size = 2;

  for (const [key, arg] of Object.entries(value)) {
    if (
      omittedField(key) ||
      key.length > EVENT_EXCERPT_CHARS ||
      (arg !== null && typeof arg === "object")
    ) {
      continue;
    }

    if (typeof arg === "string" && arg.length > EVENT_EXCERPT_CHARS) continue;

    const entry: [string, unknown] = [
      redactText(key),
      typeof arg === "string" ? scalarText(arg) : arg,
    ];

    size += JSON.stringify(entry).length;
    if (size > EVENT_EXCERPT_CHARS) break;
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
