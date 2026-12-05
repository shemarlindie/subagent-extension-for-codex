import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";

import { fileMime } from "../../../shared/attachments/file-type.ts";
import {
  ATTACHMENT_LIMITS,
  ATTACHMENT_PAGE_BYTES,
  isBinaryFormat,
  type AttachmentPage,
  type MessageAttachment,
} from "../../../shared/attachments/model.ts";
import {
  decodeFileCursor,
  encodeFileCursor,
} from "../../../shared/changes/changes.ts";
import { OPEN_FLAGS } from "./project-file.ts";

/** One version of a stored file, recognized without reading its content. */
const revisionOf = (info: BigIntStats) =>
  createHash("sha256")
    .update(`${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}`)
    .digest("hex");

/** Validate the whole first read. Follow-up pages read only their requested range. */
function validContent(content: Buffer, attachment: MessageAttachment) {
  if (!isBinaryFormat(attachment.format)) return isUtf8(content);

  return (
    attachment.bytes === content.length &&
    fileMime(content, attachment.path ?? attachment.title) ===
      attachment.mime_type
  );
}

/** Encode complete characters only. The next read starts at the first unconsumed byte. */
function encodePage(bytes: Buffer, binary: boolean, more: boolean) {
  if (binary) {
    return { content: bytes.toString("base64"), consumed: bytes.length };
  }

  try {
    const content = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes, { stream: more });

    return {
      content,
      consumed: more ? Buffer.byteLength(content) : bytes.length,
    };
  } catch {
    throw new Error("Invalid file cursor");
  }
}

/**
 * One page of an attachment's stored file, ending on a whole character. The
 * first page checks the whole file, and later pages read only their range.
 * A cursor fails if the file changed after the page that returned it. A file
 * that is gone, isn't a regular file, is larger than any attachment or doesn't
 * match its stored format is unavailable.
 */
export async function attachmentPage(
  path: string,
  attachment: MessageAttachment,
  cursor?: string,
): Promise<AttachmentPage> {
  const unavailable = { attachment, state: "unavailable" } as const;
  const page = cursor ? decodeFileCursor(cursor) : undefined;
  let file: FileHandle;

  try {
    file = await open(path, OPEN_FLAGS);
  } catch {
    return unavailable;
  }

  try {
    const info = await file.stat({ bigint: true });

    if (!info.isFile() || info.size > ATTACHMENT_LIMITS.messageBytes) {
      return unavailable;
    }

    const size = Number(info.size);
    const revision = revisionOf(info);

    if (page && page.tree !== revision) {
      throw new Error("The attachment changed while it was read");
    }

    const offset = page?.offset ?? 0;
    if (offset > size) throw new Error("Invalid file cursor");
    const binary = isBinaryFormat(attachment.format);

    // Full binary pages end on a base64 group so the panel can join their strings.
    const pageSize = binary
      ? ATTACHMENT_PAGE_BYTES - (ATTACHMENT_PAGE_BYTES % 3)
      : ATTACHMENT_PAGE_BYTES;

    const length = Math.min(pageSize, size - offset);
    // Read one extra byte on the first page to detect growth since stat.
    const buffer = Buffer.alloc(page ? length : size + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);

    if (
      !page &&
      (bytesRead !== size ||
        !validContent(buffer.subarray(0, size), attachment))
    ) {
      return unavailable;
    }

    if (bytesRead < length) {
      throw new Error("The attachment changed while it was read");
    }

    const { content, consumed } = encodePage(
      buffer.subarray(0, length),
      binary,
      offset + length < size,
    );

    const stop = offset + consumed;

    return {
      attachment,
      state: "present",
      ...(binary
        ? { encoding: "base64" as const, mime_type: attachment.mime_type }
        : {}),
      content,
      ...(stop < size ? { next_cursor: encodeFileCursor(revision, stop) } : {}),
    };
  } finally {
    await file.close();
  }
}
