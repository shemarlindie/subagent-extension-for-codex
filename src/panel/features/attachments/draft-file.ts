import { fileMime } from "../../../core/shared/attachments/file-type.ts";
import {
  ATTACHMENT_LIMITS,
  type StagedUploadInput,
  type UploadInput,
} from "../../../core/shared/attachments/model.ts";
import { fileFormat, type PreviewFile } from "../file-preview/file-format.ts";

export type DraftFile = {
  id: number;
  name: string;
  size: number;
  mime?: string;
  upload?: UploadInput;
  /** A small copy of an image for its chip and hover preview. */
  thumbnail?: string;
  /** The content hash of the copy staged for the host to open, which a send reuses. */
  staged?: string;
};

/**
 * The draft's files in order, by id. Opening a file replaces the list with
 * its staged copy, so the same selection compares by id.
 */
export const draftFileIds = (files?: DraftFile[]) =>
  (files ?? []).map((file) => file.id).join();

/** A draft file whose content has loaded, so it can be sent. */
export type LoadedFile = DraftFile & { upload: UploadInput };

export const isLoaded = (file: DraftFile): file is LoadedFile =>
  Boolean(file.upload);

/** The hover preview's largest side at 2x pixel density. */
const THUMBNAIL_SIZE = 400;

/** Decodes the image, which also validates it, and scales a small copy. */
async function imageThumbnail(file: File) {
  const image = await createImageBitmap(file);

  const scale = Math.min(
    1,
    THUMBNAIL_SIZE / Math.max(image.width, image.height),
  );

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();

  return canvas.toDataURL("image/webp");
}

export async function loadFile(file: File, name: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = fileMime(bytes, name);

  // The service accepts an image the browser can't decode, so neither drops it.
  const thumbnail = mime?.startsWith("image/")
    ? await imageThumbnail(file).catch(() => undefined)
    : undefined;

  let binary = "";

  for (let i = 0; i < bytes.length; i += 16384) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  }

  return { upload: draftUpload(name, btoa(binary)), mime, thumbnail };
}

/** Creates an upload from the file name and base64 contents. */
export function draftUpload(name: string, data: string): UploadInput {
  return {
    source: "upload",
    name,
    summary: `User attached ${name}.`.slice(0, ATTACHMENT_LIMITS.summaryChars),
    data,
  };
}

/** Whether the panel can preview the file. Documents have no viewer. */
export const draftPreviewable = ({ name, mime }: DraftFile) =>
  fileFormat({ path: name, content: "", mime_type: mime }) !== "document";

/** Decode an upload when a preview needs its bytes. */
export const uploadBytes = (upload: UploadInput) =>
  Uint8Array.from(atob(upload.data), (char) => char.charCodeAt(0));

/** Reuse bytes read for type detection. Images keep their base64 content. */
export function draftPreview(
  upload: UploadInput,
  mime?: string,
  bytes?: Uint8Array,
): PreviewFile {
  if (mime) return { path: upload.name, content: upload.data, mime_type: mime };

  return {
    path: upload.name,
    content: new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      bytes ?? uploadBytes(upload),
    ),
    mime_type: "text/plain",
  };
}

/**
 * The start or send request's `attachments`, left out when there are none. A
 * staged file sends its hash in place of its content.
 */
export function uploadArguments(files: readonly LoadedFile[] = []) {
  const attachments = files.map(
    ({ upload, staged }): UploadInput | StagedUploadInput => {
      if (!staged) return upload;
      const { data: _, ...rest } = upload;

      return { ...rest, staged };
    },
  );

  return attachments.length ? { attachments } : {};
}

export function fileLimit(file: Pick<File, "size">, prior: DraftFile[]) {
  if (!file.size) return "Empty file or folder.";

  if (prior.length >= ATTACHMENT_LIMITS.count) {
    return `Choose up to ${ATTACHMENT_LIMITS.count} files.`;
  }

  if (
    prior.reduce((sum, item) => sum + item.size, file.size) >
    ATTACHMENT_LIMITS.messageBytes
  ) {
    return `Files exceed ${ATTACHMENT_LIMITS.messageBytes / 1024 / 1024} MiB.`;
  }

  return undefined;
}
