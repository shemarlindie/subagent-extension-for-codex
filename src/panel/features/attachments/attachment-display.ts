import { OCTET_STREAM } from "../../../core/shared/attachments/file-type.ts";
import {
  isBinaryFormat,
  type MessageAttachment,
} from "../../../core/shared/attachments/model.ts";
import type { IconName } from "../../shared/components/icons/icons.tsx";
import { formatBytes } from "../../shared/utils/format.ts";
import type { PreviewFile } from "../file-preview/file-format.ts";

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

/**
 * "+12 −3" for a diff, "lines 44–55" for a line range, the size of an image
 * or document, otherwise its line count.
 */
export function attachmentSize(attachment: MessageAttachment) {
  if (isBinaryFormat(attachment.format)) {
    return formatBytes(attachment.bytes ?? 0);
  }

  const { start_line: start, end_line: end } = attachment;

  if (attachment.source === "diff") {
    return `+${attachment.additions ?? 0} −${attachment.deletions ?? 0}`;
  }

  if (start !== undefined && end !== undefined) {
    return start === end ? `line ${start}` : `lines ${start}–${end}`;
  }

  return `${attachment.lines} ${attachment.lines === 1 ? "line" : "lines"}`;
}

/** A chip's short line range, such as "L44–55". Absent for a whole file. */
export function attachmentRange({
  start_line: start,
  end_line: end,
}: MessageAttachment) {
  if (start === undefined || end === undefined) return undefined;

  return start === end ? `L${start}` : `L${start}–${end}`;
}

/**
 * The title chips and the dialog show. A generated title's `:44-55` suffix is
 * left off, since both show the range beside it.
 */
export function displayTitle({
  title,
  start_line,
  end_line,
}: MessageAttachment) {
  const suffix = `:${start_line}-${end_line}`;

  return start_line !== undefined &&
    title.length > suffix.length &&
    title.endsWith(suffix)
    ? title.slice(0, -suffix.length)
    : title;
}

/** Where an attachment the parent agent sent came from, with its size. */
export function attachmentOrigin(attachment: MessageAttachment) {
  const files = attachment.files ?? 0;

  const size =
    attachment.source === "diff"
      ? `${files} ${files === 1 ? "file" : "files"}, ${attachmentSize(attachment)}`
      : attachmentSize(attachment);

  if (attachment.source === "inline") {
    return `Inline · ${size}`;
  }

  return attachment.path ? `${attachment.path} · ${size}` : size;
}

const extensions = {
  image: "",
  document: "",
  diff: ".diff",
  code: ".txt",
  markdown: ".md",
  text: ".txt",
} as const;

/**
 * The attachment as a file to preview. Its format picks the viewer, so a
 * label or file name such as notes.md or image.png can't turn text into
 * Markdown or an image. The path still picks source highlighting, and an
 * attachment without one is named for its title and format.
 */
export function attachmentFile(
  attachment: MessageAttachment,
  content: string,
): PreviewFile {
  return {
    path:
      attachment.path ?? `${attachment.title}${extensions[attachment.format]}`,
    content,
    format: isBinaryFormat(attachment.format) ? undefined : attachment.format,
    mime_type: attachment.mime_type,
    ...(attachment.start_line ? { start_line: attachment.start_line } : {}),
  };
}
