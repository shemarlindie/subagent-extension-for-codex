import type { Event } from "../../../src/core/shared/events/types.ts";
import {
  chatWindow,
  type ChatWindowArgs,
} from "../../../src/core/shared/tasks/conversation/chat-window.ts";
import { chatItems } from "../../../src/core/shared/tasks/conversation/chat.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { chatAttachments } from "./attachment-scenarios.ts";
import { previewReadState } from "./unread-tools.ts";

/** A fixture task's Chat for a view, read as the service's `chatRead` reads it. */
export function previewChat(
  task: Task,
  events: Event[],
  args: Record<string, unknown>,
) {
  const after = Number(args.after ?? 0);
  const read = previewReadState(task.id);

  // The panel sends the window's bounds as the service's schema reads them.
  const bounds = args as Omit<ChatWindowArgs, "after" | "unreadThrough"> & {
    latest?: true;
  };

  const window = chatWindow(chatItems(task, events), {
    ...bounds,
    after,
    ...(read.unread && !bounds.latest && { unreadThrough: read.through }),
  });

  // As the service does, each read of the request or a sent message adds its attachments.
  const returned = [
    ...(window.earlier ?? []),
    ...window.items,
    ...(window.later ?? []),
  ];

  for (const item of returned) {
    if (item.kind !== "message" || item.message.from === "worker") continue;
    const attachments = chatAttachments(task.id, item.message.id);
    if (attachments?.length) item.message.attachments = attachments;
  }

  return { ...window, next_cursor: Math.max(after, events.at(-1)?.id ?? 0) };
}
