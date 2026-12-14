import type { MessageAttachment } from "../../../../../core/shared/attachments/model.ts";
import type { ChatVisual } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { view } from "../../ui/view.ts";
import { readingPage } from "./navigation.ts";

export type Preview =
  | { kind: "reply"; message: ConversationMessage }
  | { kind: "attachment"; attachment: MessageAttachment }
  | ChatVisual
  | ChatChild
  | { kind: "reference"; path: string; message: ConversationMessage };

/** Leave the underlying timeline and its focused turn intact while inspecting a row. */
export function inspect(item: Preview) {
  const { local, reader, event, state } = view();

  if (readingPage(state, local) === "conversation") {
    reader.cover(event.props.scroll.offset);
  }

  local.navigate("preview:inspect", item);
}

export function closePreview() {
  const { reader, local, host } = view();
  local.forget("preview:inspect");
  reader.update();
  host.redraw();
}
