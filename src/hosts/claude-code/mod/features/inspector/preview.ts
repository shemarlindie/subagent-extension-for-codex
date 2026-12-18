import type { MessageAttachment } from "../../../../../core/shared/attachments/model.ts";
import type { ChatVisual } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { view } from "../../ui/view.ts";

export type Preview =
  | { kind: "text"; message: ConversationMessage }
  | { kind: "reply"; message: ConversationMessage }
  | { kind: "attachment"; attachment: MessageAttachment }
  | ChatVisual
  | ChatChild
  | { kind: "reference"; path: string; message: ConversationMessage };

/** Leave the underlying timeline and its focused turn intact while inspecting a row. */
export function inspect(item: Preview) {
  const { local } = view();
  local.navigate("preview:inspect", item);
}

export function closePreview() {
  view().local.navigate("preview:inspect", undefined);
}
