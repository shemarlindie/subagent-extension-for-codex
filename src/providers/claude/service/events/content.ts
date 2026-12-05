import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { ActivityContent } from "../../../../core/shared/providers/activity/presentation-contract.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export const record = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {};

/** Read SDK and stored content with the same field projections. */
export function claudeActivityContent(value: string | object): ActivityContent {
  if (typeof value === "string") return value;

  return (
    decodeClaudeActivityContent(value, false) ?? {
      type: "opaque",
      data: { ...value },
    }
  );
}

function decodeToolResultContent(
  value: Record<string, unknown>,
  toolId: string,
  stored: boolean,
): ActivityContent | undefined {
  let content: string | ActivityContent[] | undefined = "";

  if (typeof value.content === "string") {
    content = value.content;
  } else if (Array.isArray(value.content)) {
    content = contentBlocks(value.content, stored);
  }

  if (content === undefined) return undefined;

  return {
    type: "tool_result",
    tool_use_id: toolId,
    content,
    ...(typeof value.is_error === "boolean"
      ? { is_error: value.is_error }
      : {}),
  };
}

/** Decode a complete transcript body or the nested content of a tool result. */
export function contentBlocks(
  value: unknown,
  stored = true,
): ActivityContent[] | undefined {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return undefined;

  const blocks = value.map((item: unknown) =>
    decodeClaudeActivityContent(item, stored),
  );

  return blocks.every((block) => block !== undefined) ? blocks : undefined;
}

/** Validates fixture or serialized content blocks before translating them. */
export function decodeClaudeActivityContent(
  value: unknown,
  stored = true,
): ActivityContent | undefined {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return undefined;

  if (value.type === "text" && typeof value.text === "string") {
    return { type: "text", text: value.text };
  }

  if (value.type === "thinking" && typeof value.thinking === "string") {
    return { type: "thinking", thinking: value.thinking };
  }

  if (
    value.type === "input_json_delta" &&
    typeof value.partial_json === "string"
  ) {
    return { type: "input_json_delta", partial_json: value.partial_json };
  }

  if (stored && value.type === "opaque" && isRecord(value.data)) {
    return { type: "opaque", data: value.data };
  }

  if (
    value.type === "tool_use" &&
    typeof value.id === "string" &&
    typeof value.name === "string"
  ) {
    return {
      type: "tool_use",
      id: value.id,
      name: value.name,
      input: record(value.input),
    };
  }

  if (value.type === "tool_result" && typeof value.tool_use_id === "string") {
    return decodeToolResultContent(value, value.tool_use_id, stored);
  }

  return { type: "opaque", data: value };
}

/** A message whose content is only tool calls or results. */
export function toolBlocksOnly(m: SDKMessage | undefined) {
  if (m?.type !== "assistant" && m?.type !== "user") return false;
  const content: string | { type: string }[] = m.message.content;

  return (
    Array.isArray(content) &&
    content.length > 0 &&
    content.every((b) => b.type === "tool_use" || b.type === "tool_result")
  );
}
