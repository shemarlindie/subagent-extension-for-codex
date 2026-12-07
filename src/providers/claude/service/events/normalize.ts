import type {
  SDKAssistantMessage,
  SDKMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import type { EventType } from "../../../../core/shared/events/event-types.ts";
import { contentText } from "../../../../core/shared/providers/activity/content-text.ts";
import type { ActivityContent } from "../../../../core/shared/providers/activity/types.ts";
import { normalizedClaudeFields } from "../../shared/responses.ts";
import { isWorkerTool } from "../runtime/worker-tool-names.ts";
import {
  claudeActivityContent,
  claudeActivityPresentation,
} from "./activity.ts";
import {
  childLifecycleEvent,
  childOrigin,
  isAgentTool,
  type ClaudeChildren,
} from "./child-agents.ts";
import { record } from "./content.ts";
import { isWebSearchTool, webSearchPreview } from "./web-search.ts";

const fileTools = new Set(["Read", "Write", "Edit", "NotebookEdit"]);

const fileContentFields = new Set([
  "content",
  "old_string",
  "new_string",
  "new_source",
]);

export const fileContentOmitted = "File content isn't stored.";

type ToolUseBlock = Extract<
  SDKAssistantMessage["message"]["content"][number],
  { type: "tool_use" }
>;

type ToolResultBlock = Extract<
  Exclude<SDKUserMessage["message"]["content"], string>[number],
  { type: "tool_result" }
>;

/** What a command that ran in Claude Code printed, from its replayed message. */
function localCommandOutput(m: SDKMessage) {
  if (m.type !== "user" || !("isReplay" in m)) return undefined;
  const content = m.message.content;

  return typeof content === "string"
    ? /^<local-command-stdout>([\s\S]*)<\/local-command-stdout>$/
        .exec(content)?.[1]
        ?.trim() || undefined
    : undefined;
}

/**
 * Creates the normalizer for one run. Outside full events it leaves out file
 * contents, so it remembers file tool calls to recognize their results.
 */
export function claudeMessageNormalizer(fullEvents = false) {
  const state: NormalizerState = {
    fileToolIds: fullEvents ? undefined : new Set<string>(),
    workerToolIds: new Set<string>(),
    agentCalls: new Map(),
    webSearches: new Map(),
    children: { byCall: new Map(), byTask: new Map() },
    compacted: false,
  };

  return (c: RunContext, m: SDKMessage, measured?: ClaudeMeasurements) =>
    normalizeClaudeMessage(c, m, fullEvents, state, measured);
}

/**
 * What the provider measured when a message arrived, kept with its activity:
 * after a compaction, the context size the context usage meter shows.
 */
export type ClaudeMeasurements = { context_tokens_after?: number };

/** The measurements an event kept, so tools can derive it again. */
export function keptMeasurements(
  data: Record<string, unknown>,
): ClaudeMeasurements | undefined {
  return typeof data.context_tokens_after === "number"
    ? { context_tokens_after: data.context_tokens_after }
    : undefined;
}

type NormalizerState = {
  fileToolIds: Set<string> | undefined;
  /** Worker tool calls, whose results are left out with them. */
  workerToolIds: Set<string>;
  /** Agent calls held back until their result, in case no child starts. */
  agentCalls: Map<string, EventPayloadMap["tool.started"]>;
  /** Web search queries by call, shown with their results. */
  webSearches: Map<string, string | undefined>;
  children: ClaudeChildren;
  /** A compaction ran, so the next synthetic user message is its summary. */
  compacted: boolean;
};

/**
 * A system message that stands in for a user message Claude Code adds itself:
 * a command's output, or the summary a compaction continues from.
 */
function standInMessage(m: SDKMessage, state: NormalizerState) {
  if (m.type === "system" && m.subtype === "compact_boundary") {
    state.compacted = true;
  }

  if (m.type !== "user") return undefined;
  const output = localCommandOutput(m);

  if (output !== undefined) {
    // The same shape as the SDK's own local_command_output message.
    return {
      type: "system",
      subtype: "local_command_output",
      uuid: m.uuid,
      content: output,
    };
  }

  if (
    state.compacted &&
    m.isSynthetic &&
    typeof m.message.content === "string"
  ) {
    state.compacted = false;

    return {
      type: "system",
      subtype: "compact_summary",
      uuid: m.uuid,
      text: m.message.content,
    };
  }

  return undefined;
}

/**
 * Translates an SDK message into task events: assistant and user content
 * blocks become messages and tool calls, init and result become the turn's
 * start and completion, and anything else is kept as opaque Claude activity.
 */
function normalizeClaudeMessage(
  c: RunContext,
  m: SDKMessage,
  fullEvents: boolean,
  state: NormalizerState,
  measured: ClaudeMeasurements | undefined,
) {
  const { fileToolIds, workerToolIds, agentCalls, webSearches, children } =
    state;

  const origin = childOrigin(m, children);
  const occurredAt = nativeTime(m);
  const responseRef = fullEvents ? globalThis.crypto.randomUUID() : undefined;
  let recorded = false;

  function present<T extends object>(type: string, fields: T) {
    const payload = {
      ...fields,
      ...(responseRef && { response_ref: responseRef }),
      ...(responseRef && !recorded && { raw_response: m }),
    };

    recorded = true;

    const activity = claudeActivityPresentation({
      type,
      data: payload,
      rawResponse: m,
    });

    return { ...payload, activity };
  }

  // Whether the message also becomes activity: when it's empty or failed, or
  // under full events when its blocks recorded nothing, as worker tool blocks
  // don't, so its original response still reaches diagnostics.
  const unrecorded = (content: readonly unknown[]) =>
    !content.length ||
    ("error" in m && Boolean(m.error)) ||
    (responseRef !== undefined && !recorded);

  const emit = <K extends EventType, D extends EventPayloadMap[K]>(
    type: K,
    data: D,
  ) => {
    const messageFields =
      (type === "agent.message" || type === "agent.content") &&
      (m.type === "assistant" || m.type === "user")
        ? {
            message_id: m.type === "assistant" ? m.message.id : m.uuid,
            parent_tool_use_id: m.parent_tool_use_id,
          }
        : {};

    c.emit(
      type,
      present(type, {
        ...messageFields,
        ...(origin && { agent_origin: origin }),
        ...data,
      }),
      occurredAt,
    );
  };

  // A synthetic SDK message can supply the visible event's fields.
  const emitActivity = (message: object) => {
    const type = "claude.activity";

    c.emitOpaque(
      type,
      present(type, { ...normalizedClaudeFields(message), ...measured }),
      occurredAt,
    );
  };

  // An assistant message's text block repeats its text, so only user content
  // keeps one.
  const emitText = (text: string, content: ActivityContent) => {
    if (m.type === "assistant") emit("agent.message", { role: m.type, text });
    else emit("agent.content", { role: "user", text, content });
  };

  const emitToolUse = (b: ToolUseBlock) => {
    if (isWorkerTool(b.name)) {
      // Worker tools show no rows. Those with events record them themselves.
      workerToolIds.add(b.id);
    } else if (isAgentTool(b.name)) {
      agentCalls.set(b.id, { id: b.id, name: b.name, input: record(b.input) });
    } else if (isWebSearchTool(b.name)) {
      const input = record(b.input);
      const query = typeof input.query === "string" ? input.query : undefined;
      webSearches.set(b.id, query);
      emit("tool.started", { id: b.id, name: "Web search", input });
    } else {
      emit("tool.started", {
        id: b.id,
        name: b.name,
        input: storedToolInput(b.id, b.name, b.input, fileToolIds),
      });
    }
  };

  const emitToolResult = (b: ToolResultBlock) => {
    const id = b.tool_use_id;
    const agentCall = agentCalls.get(id);
    agentCalls.delete(id);

    // A started child's markers stand in for its Agent call. A call that
    // started none shows as an ordinary tool.
    if (workerToolIds.delete(id) || children.byCall.has(id)) return;
    if (agentCall) emit("tool.started", agentCall);

    const content = Array.isArray(b.content)
      ? b.content.map(claudeActivityContent)
      : b.content;

    if (webSearches.has(id)) {
      const output = "tool_use_result" in m ? m.tool_use_result : undefined;
      const query = webSearches.get(id);
      webSearches.delete(id);

      emit("tool.completed", {
        id,
        error: b.is_error,
        ...webSearchPreview(query, output, contentText(content)),
      });

      return;
    }

    // A failed file tool keeps its error text.
    const fileResult = fileToolIds?.delete(id) && !b.is_error;

    emit("tool.completed", {
      id,
      error: b.is_error,
      content: fileResult ? fileContentOmitted : content,
    });
  };

  const standIn = standInMessage(m, state);
  const lifecycle = childLifecycleEvent(m, children);

  if (lifecycle) {
    const { error: _, content: __, ...marker } = lifecycle;
    emit("tool.started", marker);
    emit("tool.completed", lifecycle);
  } else if (lifecycle === null) {
    // The child's own rows show its progress.
  } else if (standIn) {
    emitActivity(standIn);

    return standIn.content;
  } else if (m.type === "assistant" || m.type === "user") {
    const content = m.message.content;

    if (typeof content === "string") {
      emitText(content, content);
    } else {
      for (const b of content) {
        if (b.type === "text") {
          emitText(b.text, claudeActivityContent(b));
        } else if (b.type === "tool_use") {
          emitToolUse(b);
        } else if (b.type === "tool_result") {
          emitToolResult(b);
        } else {
          emit("agent.content", {
            role: m.type,
            content: claudeActivityContent(b),
          });
        }
      }

      if (unrecorded(content)) emitActivity(m);
    }
  } else if (m.type === "system" && m.subtype === "init") {
    emit("agent.started", { model: m.model, tools: m.tools });
  } else if (m.type === "result") {
    const fields = normalizedClaudeFields(m);
    // The service records a successful result as the turn's reply.
    if (!m.is_error) delete fields.result;

    emit("agent.completed", {
      ...fields,
      cost_usd: m.total_cost_usd,
      usage: m.usage,
    });
  } else {
    emitActivity(m);
  }

  return undefined;
}

/**
 * The message's native time as normalized UTC, when it has a valid one. It
 * comes from the originating host's clock, so it is stored for display and
 * Claude ordering stays on event IDs.
 */
function nativeTime(m: SDKMessage) {
  const time = "timestamp" in m ? Date.parse(String(m.timestamp)) : NaN;

  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/** File tool input keeps its paths and options, without file contents. */
function storedToolInput(
  id: string,
  name: string,
  value: unknown,
  fileToolIds: Set<string> | undefined,
) {
  const input = record(value);
  if (!fileToolIds || !fileTools.has(name)) return input;

  fileToolIds.add(id);

  return Object.fromEntries(
    Object.entries(input).filter(([key]) => !fileContentFields.has(key)),
  );
}
