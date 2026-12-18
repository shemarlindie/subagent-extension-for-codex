import { realpath, stat } from "node:fs/promises";

import { AttachmentError } from "../../../shared/attachments/attachment-error.ts";
import { fileMime } from "../../../shared/attachments/file-type.ts";
import type { FilePage } from "../../../shared/attachments/model.ts";
import type { Store } from "../tasks/storage/store.ts";
import { filePage } from "./attachment-page.ts";

const MB = 1024 * 1024;

/** The panel reads a whole image for its thumbnail, so larger ones are slow. */
const MAX_BYTES = 10 * MB;

/**
 * A page of an image as it is on disk now, wherever it is. Only a path the
 * task's worker viewed can be read. It is unavailable when the file is gone,
 * and other errors are what Chat shows in the image's place.
 */
export async function viewedImagePage(
  store: Store,
  taskId: string,
  path: string,
  cursor?: string,
): Promise<FilePage> {
  if (!store.viewedImage(taskId, path)) {
    throw new AttachmentError("This task's worker didn't view that image.");
  }

  const source = await realpath(path).catch(() => undefined);
  if (!source) return { state: "unavailable" };
  const { size } = await stat(source);

  if (size > MAX_BYTES) {
    throw new AttachmentError(
      `Too large to show (${Math.round(size / MB)} MB)`,
    );
  }

  const page = await filePage(
    source,
    {
      binary: true,
      valid: (content) =>
        fileMime(content, source)?.startsWith("image/") ?? false,
    },
    cursor,
  );

  if (page.state === "unavailable") {
    throw new AttachmentError("Can't show this file");
  }

  return page;
}
