import type {
  AttachmentPage,
  MessageAttachment,
} from "../../../../../core/shared/attachments/model.ts";
import {
  attachmentFile,
  attachmentOrigin,
  displayTitle,
} from "../../../../../panel/features/attachments/attachment-display.ts";
import { readPreviewPages } from "../../../../../panel/features/file-preview/read-preview-pages.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Link } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { canDrawImage, FileView } from "../files/file-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";

type AttachmentProps = { taskId: string; attachment: MessageAttachment };

/** An open attachment's content, with a link to its file. */
function AttachmentContent({ taskId, attachment }: AttachmentProps) {
  const { controller, local } = view();

  const args = {
    task_id: taskId,
    message_id: attachment.message_id,
    position: attachment.position,
  };

  const id = `${taskId}:${attachment.message_id}:${attachment.position}`;

  const linkOnly =
    attachment.format === "document" ||
    (attachment.format === "image" && !canDrawImage(attachment.mime_type));

  const read = linkOnly
    ? undefined
    : local.load(`preview:attachment:${id}`, () =>
        readPreviewPages((cursor) =>
          controller.tool<AttachmentPage>(
            "app_get_attachment",
            cursor ? { ...args, cursor } : args,
          ),
        ),
      );

  const path = local.load(`preview:attachment-path:${id}`, () =>
    controller.tool<{ path: string }>("app_get_attachment_path", args),
  );

  const content = () => {
    if (!read) {
      if (path.loading) return <Loading />;

      return path.error ? <Failure>{path.error}</Failure> : null;
    }

    if (read.loading) return <Loading />;
    if (read.error) return <Failure>{read.error}</Failure>;

    if (read.value?.state !== "present") {
      return <Help>This attachment is no longer available.</Help>;
    }

    return (
      <FileView file={attachmentFile(attachment, read.value.content ?? "")} />
    );
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Help>{attachmentOrigin(attachment)}</Help>
      {attachment.summary && <Help>{attachment.summary}</Help>}
      {path.value && <Link href={fileUrl(path.value.path)} label="Open file" />}
      {content()}
    </Box>
  );
}

type MessageAttachmentsProps = {
  taskId: string;
  attachments: MessageAttachment[];
};

/** The files sent with a message, each opening in place. */
export const MessageAttachments = ({
  taskId,
  attachments,
}: MessageAttachmentsProps) => (
  <Box flexDirection="column">
    {attachments.map((attachment) => (
      <Disclosure
        id={`attachment:${taskId}:${attachment.message_id}:${attachment.position}`}
        title={displayTitle(attachment)}
        detail={attachment.format}
        content={() => (
          <AttachmentContent taskId={taskId} attachment={attachment} />
        )}
      />
    ))}
  </Box>
);
