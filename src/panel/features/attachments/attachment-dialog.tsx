import { useMemo } from "react";

import {
  isBinaryFormat,
  type MessageAttachment,
} from "../../../core/shared/attachments/model.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../shared/components/loading-spinner/loading-spinner.tsx";
import { StepNav } from "../../shared/components/step-nav/step-nav.tsx";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { fileFormat } from "../file-preview/file-format.ts";
import { FilePreviewHeading } from "../file-preview/file-preview-heading.tsx";
import { FilePreviewOptions } from "../file-preview/file-preview-options.tsx";
import { FilePreview } from "../file-preview/file-preview.tsx";
import { FileToolbar } from "../file-preview/file-toolbar.tsx";
import { usePreviewRead } from "../file-preview/use-preview-read.ts";
import type { Task } from "../tasks/types.ts";
import {
  attachmentFile,
  attachmentOrigin,
  displayTitle,
} from "./attachment-display.ts";
import { attachmentIcon } from "./attachment-icon.ts";

type AttachmentProps = { attachment: MessageAttachment };

/**
 * The parent agent's summary and where the file came from. An upload's summary
 * only repeats its name, so uploads show just the file row, as in the composer.
 */
function AttachmentHeader({ attachment }: AttachmentProps) {
  if (attachment.source === "upload") return null;

  return (
    <div className="attachment-header">
      <Icon name={attachmentIcon(attachment)} size={13} />
      <div>
        <p className="attachment-summary">{attachment.summary}</p>
        <p className="attachment-origin">{attachmentOrigin(attachment)}</p>
      </div>
    </div>
  );
}

/**
 * The file row from the attachment's record, for states without content. A
 * text attachment's size is its character count until its content is read.
 */
function AttachmentToolbar({ attachment }: AttachmentProps) {
  const file = attachmentFile(attachment, "");

  return (
    <FileToolbar
      path={file.path}
      format={fileFormat(file)}
      bytes={
        isBinaryFormat(attachment.format)
          ? (attachment.bytes ?? 0)
          : attachment.chars
      }
    />
  );
}

/** A document has no viewer, so the dialog shows only its file row and summary. */
function DocumentAttachment({ attachment }: AttachmentProps) {
  return (
    <div className="attachment-preview">
      <AttachmentToolbar attachment={attachment} />
      <AttachmentHeader attachment={attachment} />
      <p className="help">
        The panel can't preview this file type. The worker opens it with its own
        tools.
      </p>
    </div>
  );
}

type AttachmentPreviewProps = {
  task: Task;
  attachment: MessageAttachment;
};

/** The attachment's file row and summary, then its content in a file viewer. */
function AttachmentPreview({ task, attachment }: AttachmentPreviewProps) {
  const args = useMemo(
    () => ({
      task_id: task.id,
      message_id: attachment.message_id,
      position: attachment.position,
    }),
    [task.id, attachment.message_id, attachment.position],
  );

  const last = usePreviewRead("app_get_attachment", args);
  const read = last?.args === args ? last : undefined;
  const page = read?.status === "ready" ? read.page : undefined;

  const wrapLines = useSnapshot(
    (state) => state.panelSettings.attachment_wrap_lines,
  );

  return (
    <div className="attachment-preview" aria-busy={!read}>
      {page?.state === "present" ? (
        <FilePreview
          file={attachmentFile(page.attachment, page.content ?? "")}
          wrapLines={wrapLines}
          before={<AttachmentHeader attachment={attachment} />}
        />
      ) : (
        <>
          <AttachmentToolbar attachment={attachment} />
          <AttachmentHeader attachment={attachment} />
        </>
      )}
      {!read && (
        <div
          className="file-preview-loading"
          role="status"
          aria-label="Loading attachment"
        >
          <LoadingSpinner />
        </div>
      )}
      {read?.status === "error" && (
        <p className="form-error" role="alert">
          {read.message}
        </p>
      )}
      {page?.state === "unavailable" && (
        <p className="help">
          This attachment's file is unavailable. It was removed from the
          extension's data folder or changed there.
        </p>
      )}
    </div>
  );
}

type AttachmentNavProps = {
  attachment: MessageAttachment;
  attachments: MessageAttachment[];
};

/** Steps through the message's attachments in the order its chips show. */
function AttachmentNav({ attachment, attachments }: AttachmentNavProps) {
  const controller = useController();

  return (
    <StepNav
      label="Attachments"
      noun="attachment"
      index={attachments.findIndex((a) => a.position === attachment.position)}
      items={attachments}
      onStep={(next) => controller.showAttachment(next)}
    />
  );
}

export const attachmentDialog = defineDialog<"attachment">({
  title: ({ attachment }) => displayTitle(attachment),
  render: ({ task, attachment }) =>
    attachment.format === "document" ? (
      <DocumentAttachment attachment={attachment} />
    ) : (
      <AttachmentPreview task={task} attachment={attachment} />
    ),
  headingActions: ({ attachment, attachments }) => (
    <FilePreviewHeading>
      {/* A lone attachment has nowhere to step to. */}
      {attachments.length > 1 && (
        <AttachmentNav attachment={attachment} attachments={attachments} />
      )}
      {!isBinaryFormat(attachment.format) && (
        <FilePreviewOptions setting="attachment_wrap_lines" />
      )}
    </FilePreviewHeading>
  ),
});

export const draftAttachmentDialog = defineDialog<"draft-attachment">({
  title: ({ file }) => file.path,
  render: ({ file }) => <FilePreview file={file} />,
});
