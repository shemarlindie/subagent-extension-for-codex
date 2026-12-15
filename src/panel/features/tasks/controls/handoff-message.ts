import type { ChangeScope } from "../../../../core/shared/changes/changes.ts";
import type { Task } from "../types.ts";

export type HandoffTarget =
  | { kind: "reply"; id: string }
  | { kind: "file"; path: string; scope?: ChangeScope }
  | { kind: "artifact"; path: string }
  | { kind: "changes"; scope: ChangeScope };

const excerpt = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}… (truncated)` : text;

/** How the message names a target, how to find it and what precedes its excerpt. */
function targetDetails(task: Task, target: HandoffTarget) {
  const taskId = `task_id=${JSON.stringify(task.id)}`;

  switch (target.kind) {
    case "reply":
      return {
        subject: "this reply",
        identity: `Reply ID: ${JSON.stringify(target.id)}`,
        instructions: `Retrieve the conversation with list_messages using ${taskId} and find the reply with this exact ID, following next_cursor if needed.`,
        context: "Selected reply excerpt: ",
      };
    case "artifact":
      return {
        subject: "this attachment or visual",
        identity: `Stored file: ${JSON.stringify(target.path)}`,
        instructions: "Read the selected file at the stored path.",
        context: "Title: ",
      };

    case "file": {
      const turn = target.scope === "turn";

      const scope = target.scope
        ? `, scope=${JSON.stringify(target.scope)}`
        : "";

      return {
        subject: "this file",
        identity: `File path: ${JSON.stringify(target.path)}${turn ? `\nScope: turn ${task.turn}` : ""}`,
        instructions: `${turn ? "If the latest turn has changed, say so and stop. " : ""}Retrieve the task diff with get_changes using ${taskId}${scope}, following next_cursor if needed, and locate this exact file path. Read its contents with get_changed_file using ${taskId} and path=${JSON.stringify(target.path)}. For large files, pass next_cursor back as cursor until all contents are read.`,
        context: "Selected file excerpt: ",
      };
    }

    case "changes":
      return {
        subject: "the recorded changes",
        identity: `Scope: ${target.scope === "turn" ? `turn ${task.turn}` : "whole task"}`,
        instructions: `${target.scope === "turn" ? "If the latest turn has changed, say so and stop. " : ""}Retrieve every recorded file and its diff with get_changes using ${taskId} and scope=${JSON.stringify(target.scope)}, following next_cursor until all pages are read. Read a file's current contents with get_changed_file when its diff is not enough.`,
        context: "Recorded files:\n",
      };
  }
}

export function handoffMessage(
  task: Task,
  target?: HandoffTarget,
  contextText?: string,
) {
  if (target) {
    const { subject, identity, instructions, context } = targetDetails(
      task,
      target,
    );

    return `Help me with ${subject} from delegated task ${task.id}: ${task.title} (${task.provider}, ${task.status}).\n${identity}\nRetrieve current task state with get_task using task_id=${JSON.stringify(task.id)}. ${instructions} Inspect the evidence before proposing next steps or applying changes.\n\nRepository: ${task.repository}\nRevision: ${task.revision}\n${task.branch ? `Branch: ${task.branch}\n` : ""}${context}${contextText === undefined ? "Retrieve the selected context with the tools above." : excerpt(contextText, 5000)}`;
  }

  const reply = task.reply?.text;

  return `Review delegated task ${task.id}: ${task.title} (${task.provider}, ${task.status}).\nRetrieve current state with get_task and the conversation, including the worker's replies, with list_messages using task_id=${JSON.stringify(task.id)}. Read what it changed with get_changes, and send follow-ups with send_message. Inspect the evidence before proposing next steps or applying changes.\n\nRepository: ${task.repository}\nRevision: ${task.revision}\n${task.branch ? `Branch: ${task.branch}\n` : ""}Description excerpt: ${excerpt(task.description, 1500)}\nLatest reply excerpt: ${reply === undefined ? "No reply yet." : excerpt(reply, 2500)}`;
}
