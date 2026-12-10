import { OCTET_STREAM } from "../../../core/shared/attachments/file-type.ts";
import type { MessageAttachment } from "../../../core/shared/attachments/model.ts";
import type { IconName } from "../../shared/components/icons/icons.tsx";

/** The chip and dialog icon for an attachment's kind. */
export function attachmentIcon(attachment: MessageAttachment): IconName {
  if (attachment.format === "image") return "eye";
  if (attachment.mime_type === OCTET_STREAM) return "file";
  if (attachment.source === "diff") return "file-diff";
  if (attachment.source === "inline" && !attachment.path) return "note";

  return attachment.format === "markdown" || attachment.format === "document"
    ? "file-text"
    : "file-code";
}
