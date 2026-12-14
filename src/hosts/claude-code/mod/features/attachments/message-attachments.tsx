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
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { FileActions } from "../files/file-actions.tsx";
import { canDrawImage, FileView } from "../files/file-view.tsx";
import { inspect } from "../inspector/preview.ts";

type AttachmentProps = { task: Task; attachment: MessageAttachment };

/** An open attachment's content, with a link to its file. */
export function AttachmentContent({ task, attachment }: AttachmentProps) {
  const taskId = task.id;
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
      {content()}
      {path.value && (
        <FileActions
          task={task}
          path={path.value.path}
          title={displayTitle(attachment)}
        />
      )}
    </Box>
  );
}

type MessageAttachmentsProps = {
  taskId: string;
  attachments: MessageAttachment[];
};

/** The files sent with a message, each opening on its own page. */
export const MessageAttachments = ({
  taskId,
  attachments,
}: MessageAttachmentsProps) => (
  <Box flexDirection="column">
    {attachments.map((attachment) => (
      <NavRow
        icon="attach"
        id={`attachment:${taskId}:${attachment.message_id}:${attachment.position}`}
        label={displayTitle(attachment)}
        detail={attachment.format}
        onPress={() => inspect({ kind: "attachment", attachment })}
      />
    ))}
  </Box>
);
