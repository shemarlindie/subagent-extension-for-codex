import { childAgentName } from "../../../src/core/shared/events/child-agent.ts";
import type { EventEnvelope } from "../../../src/core/shared/events/event-contract.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { storedOptions } from "../../../src/providers/codex/shared/settings.ts";

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

/** Alias native item keys and child identities wherever the recording repeats them. */
export function codexRecordingIds(events: EventEnvelope[], session?: string) {
  const ids = new Map<string, string>();

  function alias(id: unknown, kind: "item" | "thread" | "turn") {
    if (typeof id !== "string" || !id || id === session || ids.has(id)) return;
    const key = String(ids.size + 1).padStart(8, "0");
    const replacement = `preview-${kind}-${key}`;
    ids.set(id, replacement);

    if (kind === "thread") {
      ids.set(childAgentName(id), childAgentName(replacement));
    }
  }

  // Read identity fields independently of the rest of the payload. The panel
  // also lets developers inspect events that its current schema cannot decode.
  for (const { type, data } of events) {
    if (type === "tool.started" || type === "tool.completed") {
      alias(data.id, "item");
      alias(fields(data.child_lifecycle).thread_id, "thread");
    } else if (type === "agent.message") {
      alias(data.message_id, "item");
    }

    const input =
      type === "agent.input_required" ? fields(data.request).input : data.input;

    const origin = fields(data.agent_origin ?? fields(input).agent_origin);
    alias(origin.thread_id, "thread");
    alias(origin.parent_thread_id, "thread");
    alias(origin.turn_id, "turn");
  }

  return [...ids];
}

/**
 * Codex can keep its home outside the user's home directory. A project that is
 * the home keeps the project mapping, which fixture views filter on.
 */
export function codexHomeReplacement(task: Task): [string, string][] {
  const home = storedOptions.parse(task.provider_options?.codex).effective
    ?.home;

  return home && home !== task.repository ? [[home, "/demo/codex"]] : [];
}
