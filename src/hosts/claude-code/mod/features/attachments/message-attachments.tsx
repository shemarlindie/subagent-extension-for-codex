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
import { Box, Link, Text } from "../../ui/elements.ts";
import { Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { FileView } from "../files/file-view.tsx";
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

  const read = local.load(`attachment:${id}`, () =>
    readPreviewPages((cursor) =>
      controller.tool<AttachmentPage>(
        "app_get_attachment",
        cursor ? { ...args, cursor } : args,
      ),
    ),
  );

  const path = local.load(`attachment-path:${id}`, () =>
    controller.tool<{ path: string }>("app_get_attachment_path", args),
  );

  const content = () => {
    if (read.loading) return <Loading />;
    if (read.error) return <Text color="error">{read.error}</Text>;

    if (read.value?.state !== "present") {
      return <Help>This attachment is no longer available.</Help>;
    }

    return (
      <FileView file={attachmentFile(attachment, read.value.content ?? "")} />
    );
  };

  return (
    <Box flexDirection="column">
      <Text dimColor>{attachmentOrigin(attachment)}</Text>
      {attachment.summary && <Text dimColor>{attachment.summary}</Text>}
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
