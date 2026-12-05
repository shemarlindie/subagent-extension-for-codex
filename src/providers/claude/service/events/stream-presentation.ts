import type {
  SDKMessage,
  SDKPartialAssistantMessage,
} from "@anthropic-ai/claude-agent-sdk";

import type {
  ActivityContent,
  ActivityPresentation,
} from "../../../../core/shared/providers/activity/types.ts";
import { scalarText } from "../../../../core/shared/text.ts";
import { decodeClaudeActivityContent, record } from "./content.ts";

type ActivityStream = NonNullable<ActivityPresentation["stream"]>;

type StreamDelta = Extract<
  SDKPartialAssistantMessage["event"],
  { type: "content_block_delta" }
>["delta"];

// Each supported delta appends one native field to its matching panel block.
const appendFields = new Map(
  Object.entries({
    text_delta: { field: "text", type: "text" },
    thinking_delta: { field: "thinking", type: "thinking" },
    input_json_delta: { field: "partial_json", type: "input_json_delta" },
  } as const satisfies Partial<{
    [D in StreamDelta as D["type"]]: { field: keyof D; type: string };
  }>),
);

function streamUpdate(
  index: number,
  frame: Record<string, unknown>,
  content: ActivityContent | undefined,
): ActivityStream["update"] {
  if (frame.type === "content_block_start") {
    const block =
      typeof content === "string"
        ? { type: "text" as const, text: content }
        : content;

    return block ? { index, block } : undefined;
  }

  if (frame.type !== "content_block_delta") return undefined;

  const delta = record(frame.delta);

  const append = typeof delta.type === "string" && appendFields.get(delta.type);
  if (!append) return undefined;

  return {
    index,
    append: { ...append, text: scalarText(delta[append.field]) },
  };
}

/** Decodes a current serialized stream frame or translates its typed live form. */
export function claudeStreamPresentation(
  data: Record<string, unknown>,
  rawResponse?: SDKMessage,
): ActivityStream {
  const live = rawResponse?.type === "stream_event";
  const source = live ? rawResponse : data;
  const frame = record(source.event);
  const { type, ...details } = frame;
  const frameType = typeof type === "string" ? type : undefined;
  const message = record(frame.message);

  const stream: ActivityStream = {
    id: scalarText(source.parent_tool_use_id, "root"),
    messageId: typeof message.id === "string" ? message.id : undefined,
    started: frameType === "message_start",
    completed: frameType === "message_stop",
    title: scalarText(frameType, "Streaming").replace(/[_.]/g, " "),
    details,
  };

  const content = decodeClaudeActivityContent(
    frame.delta ?? frame.content_block,
    !live,
  );

  if (content !== undefined) stream.content = content;

  const index = frame.index ?? 0;

  if (typeof index === "number" && Number.isSafeInteger(index) && index >= 0) {
    stream.update = streamUpdate(index, frame, content);
  }

  return stream;
}
