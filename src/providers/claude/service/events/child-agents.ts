import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { childLifecycleTool } from "../../../../core/shared/events/child-agent.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";

/**
 * Claude Code subagents seen in one run, by the Agent tool call that started
 * each one and by its task.
 */
export type ClaudeChildren = {
  byCall: Map<string, ChildAgentOrigin>;
  byTask: Map<string, ChildAgentOrigin>;
};

const agentTools = new Set(["Agent", "Task"]);

/** Tools that start a subagent, whose lifecycle markers stand in for its call. */
export const isAgentTool = (name: string) => agentTools.has(name);

/** The child that sent a message, when it came from a known subagent. */
export function childOrigin(m: SDKMessage, children: ClaudeChildren) {
  const parent =
    (m.type === "assistant" || m.type === "user") && m.parent_tool_use_id;

  return parent ? children.byCall.get(parent) : undefined;
}

/**
 * Maps a subagent's task messages onto the shared child lifecycle: its start,
 * then its finish or interruption. A failed child finishes with an error.
 * Returns `null` for the child's other updates, which its own rows show, and
 * `undefined` for messages of other tasks, such as background commands, which
 * keep their usual rows.
 */
export function childLifecycleEvent(
  m: SDKMessage,
  children: ClaudeChildren,
): EventPayloadMap["tool.completed"] | null | undefined {
  if (m.type !== "system") return undefined;

  if (m.subtype === "task_started") {
    if (m.task_type !== "local_agent" || !m.tool_use_id) return undefined;
    const name = m.description || m.subagent_type;

    const origin = {
      thread_id: m.tool_use_id,
      turn_id: m.run_id ?? m.task_id,
      parent_thread_id: m.session_id,
      name,
    };

    children.byCall.set(origin.thread_id, origin);
    children.byTask.set(m.task_id, origin);

    return childLifecycleTool(
      m.uuid,
      { thread_id: origin.thread_id, kind: "started", name },
      { subagent_type: m.subagent_type, prompt: m.prompt },
    );
  }

  if (
    m.subtype !== "task_progress" &&
    m.subtype !== "task_updated" &&
    m.subtype !== "task_notification"
  ) {
    return undefined;
  }

  const origin = children.byTask.get(m.task_id);
  if (!origin) return undefined;
  if (m.subtype !== "task_notification") return null;

  // The summary is the child's result, which a foreground child sends only
  // here and in its Agent call's result.
  return {
    ...childLifecycleTool(
      m.uuid,
      {
        thread_id: origin.thread_id,
        kind: m.status === "stopped" ? "interrupted" : "completed",
        name: origin.name,
      },
      {},
    ),
    error: m.status === "failed",
    content: m.summary,
  };
}
