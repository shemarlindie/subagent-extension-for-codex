import type { MessageAttachment } from "../../../core/shared/attachments/model.ts";
import { AttachmentChip, AttachmentChipContent } from "./attachment-chip.tsx";
import { AttachmentRow } from "./attachment-row.tsx";
import { useOpenAttachment } from "./use-open-attachment.ts";

type MessageAttachmentsProps = {
  taskId: string;
  attachments: MessageAttachment[];
};

/**
 * A message's attachments in one right-aligned row. Selecting one opens its
 * stored file in the host's viewer, or else the panel's preview.
 */
export function MessageAttachments({
  taskId,
  attachments,
}: MessageAttachmentsProps) {
  const open = useOpenAttachment(taskId, attachments);

  return (
    <AttachmentRow
      className="message-attachments"
      items={attachments}
      keyOf={(attachment) => attachment.position}
      chip={(attachment, maxWidth) => (
        <AttachmentChip
          attachment={attachment}
          maxWidth={maxWidth}
          onOpen={() => open(attachment)}
        />
      )}
      copy={(attachment) => (
        <span className="attachment-chip">
          <AttachmentChipContent attachment={attachment} />
        </span>
      )}
    />
  );
}
