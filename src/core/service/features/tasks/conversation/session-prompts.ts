import { join } from "node:path";

import {
  isBinaryFormat,
  type TaskAttachment,
} from "../../../../shared/attachments/model.ts";
import { eventPayload } from "../../../../shared/events/payload.ts";
import { slashCommand } from "../../../../shared/tasks/conversation/commands.ts";
import { REQUEST_ID } from "../../../../shared/tasks/conversation/messages.ts";
import type { Task, TaskMessage } from "../../../../shared/tasks/model.ts";
import type { Attachments } from "../../attachments/attachments.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Provider } from "../../providers/types.ts";
import type { Store } from "../storage/store.ts";

/** An attachment's size: its type and bytes, diff stats, or its line count. */
function attachmentSize(a: TaskAttachment) {
  if (isBinaryFormat(a.format)) return `${a.mime_type}, ${a.bytes} bytes`;
  const lines = `${a.lines} ${a.lines === 1 ? "line" : "lines"}`;
  if (a.source !== "diff") return lines;

  return `${a.files} ${a.files === 1 ? "file" : "files"}, +${a.additions} -${a.deletions}`;
}

/** Bounds the earlier conversation a new session's prompt carries. */
const MAX_TRANSCRIPT_CHARS = 50_000;

type NewSessionReason = "no_session" | "session_unavailable";

/** Builds turn prompts and checks whether the provider can resume a session. */
export class SessionPrompts {
  constructor(
    private store: Store,
    private attachments: Attachments,
  ) {}

  /**
   * Why a later turn can't resume the task's session: there is none (the
   * task failed before it existed), it belongs to another worker, or the
   * provider confirms it is missing. Undefined when it can resume. Other
   * validation errors fail the turn and keep the session for a retry.
   */
  async newSessionReason(
    t: Task,
    provider: Provider,
    ownerWorker: string,
  ): Promise<NewSessionReason | undefined> {
    if (!t.session_id) return "no_session";

    if (t.session_owner !== ownerWorker || !t.session_state_ref) {
      if (provider.retainsExecution) {
        throw new Error(
          "The saved session owner or state reference could not be verified.",
        );
      }

      return "session_unavailable";
    }

    try {
      await provider.taskPolicy.validateSession?.(t);
    } catch (error) {
      if (!(error instanceof RunError && error.code === "session_missing")) {
        throw error;
      }

      return "session_unavailable";
    }

    return undefined;
  }

  /**
   * A new session's prompt: the first turn's, then, on a later turn, the
   * earlier conversation, then the messages the worker hasn't received.
   */
  sessionPrompt(t: Task) {
    const attached = this.byMessage(t);

    const request = this.withAttachments(
      t,
      [t.description, ...(t.context ?? [])].join("\n\n"),
      attached.get(REQUEST_ID),
    );

    const transcript = t.turn > 1 ? this.transcript(t, attached) : "";

    return [
      request,
      ...(transcript ? [transcript] : []),
      ...this.unsent(t, attached),
    ].join("\n\n");
  }

  /** The task's attachments by the message they came with. */
  private byMessage(t: Task) {
    return Map.groupBy(this.attachments.list(t.id), (item) => item.message_id);
  }

  /** Append each attachment's summary, size and file to its message. */
  private withAttachments(
    t: Task,
    message: string,
    attachments: TaskAttachment[] = [],
  ) {
    if (!attachments.length) return message;
    const folder = this.attachments.folder(t.id);

    return [
      message,
      "",
      "Attachments, read them as needed:",
      ...attachments.map(
        (a) =>
          `- ${a.title} (${attachmentSize(a)}): ${a.summary}\n  ${join(folder, a.file)}`,
      ),
    ].join("\n");
  }

  /** A steer as the worker receives it, with its attachments listed. */
  delivered(t: Task, m: TaskMessage) {
    return this.withAttachments(
      t,
      m.message,
      this.attachments.list(t.id, m.id),
    );
  }

  /** The messages the worker's session hasn't received, in order. */
  private unsent(
    t: Task,
    attached: Map<string, TaskAttachment[]>,
    messages = this.store.messages.list(t.id, t.instructions_sent),
  ) {
    return messages.map((m) =>
      this.withAttachments(t, m.message, attached.get(m.id)),
    );
  }

  /**
   * The turn's only unsent message when the provider runs it as a command,
   * which needs the whole prompt to itself. Commands carry no attachments, so
   * this reads the raw text.
   */
  unsentCommand(
    t: Task,
    provider: Provider,
    messages = this.store.messages.list(t.id, t.instructions_sent),
  ) {
    const [first, second] = messages;
    if (!provider.capabilities.slash_commands || !first || second) return;
    const text = first.message;
    const command = slashCommand(text);

    return command ? { text, command } : undefined;
  }

  /** A resumed turn carries its command or the messages this session hasn't received. */
  resumedInput(t: Task, provider: Provider) {
    const messages = this.store.messages.list(t.id, t.instructions_sent);
    const command = this.unsentCommand(t, provider, messages);
    if (command) return command;
    const unsent = this.unsent(t, this.byMessage(t), messages);

    return {
      text: unsent.length ? unsent.join("\n\n") : "Continue the task.",
      command: undefined,
    };
  }

  /**
   * The messages and replies a session already received, for a new
   * session's prompt, newest kept within a bound. Messages the worker hasn't
   * received are left out, since the prompt ends with them.
   */
  private transcript(t: Task, attached: Map<string, TaskAttachment[]>) {
    const received = new Set(
      this.store.messages.list(t.id, 0, t.instructions_sent).map((m) => m.id),
    );

    const entries: string[] = [];
    let length = 0;

    const events = this.store
      .eventsOfTypes(t.id, ["task.instruction", "agent.reply"])
      .reverse();

    for (const e of events) {
      const instruction = eventPayload(e, "task.instruction");
      const reply = eventPayload(e, "agent.reply");

      if (instruction && !received.has(instruction.message_id)) {
        continue;
      }

      let entry: string | undefined;

      if (reply) {
        // A button answer only makes sense next to the question it answers.
        const ask = reply.wrap_up?.ask;
        entry = `Your reply:\n${reply.text}${ask ? `\n\nYour question under it:\n${ask}` : ""}`;
      } else if (instruction) {
        const sender = instruction.from === "parent" ? "Parent agent" : "User";

        const message = this.withAttachments(
          t,
          instruction.message,
          attached.get(instruction.message_id),
        );

        entry = `${sender}:\n${message}`;
      }

      if (entry === undefined) continue;

      if (length + entry.length > MAX_TRANSCRIPT_CHARS) {
        entries.unshift("… (earlier conversation left out)");
        break;
      }

      entries.unshift(entry);
      length += entry.length;
    }

    return entries.length
      ? [
          "This task continues in a new session. The conversation so far, after the request above:",
          ...entries,
          "The new message follows.",
        ].join("\n\n")
      : "";
  }
}
