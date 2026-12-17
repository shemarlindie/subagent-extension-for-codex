import { useEffect, useState } from "react";

import { fileMime } from "../../../../../core/shared/attachments/file-type.ts";
import type { FilePage } from "../../../../../core/shared/attachments/model.ts";
import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { fileName } from "../../../file-preview/file-format.ts";
import { readPreviewPages } from "../../../file-preview/read-preview-pages.ts";
import { base64Bytes, type Size } from "../visual/visual-image.ts";

type LoadedImage = { file: File; source: string; size: Size };

/** A row's images by id, so the gallery reuses what its thumbnails loaded. */
export type ImageReads = Map<string, Promise<LoadedImage>>;

/** A finished load, new each time its image is shown. */
export type ImageRead = {
  id: string;
  loaded?: LoadedImage;
  error?: string;
};

/** The error for an image whose file is gone. */
export const FILE_NOT_FOUND = "File not found";

/** Reads an image and decodes it, so it shows at once and at its own size. */
async function loadImage(
  path: string,
  read: (cursor?: string) => Promise<FilePage>,
) {
  const { state, content = "" } = await readPreviewPages(read);
  if (state === "unavailable") throw new Error(FILE_NOT_FOUND);
  const bytes = base64Bytes(content);
  const type = fileMime(bytes, path) ?? "";
  const image = new Image();
  image.src = `data:${type};base64,${content}`;
  await image.decode();

  return {
    file: new File([bytes], fileName(path), { type }),
    source: image.src,
    size: { width: image.naturalWidth, height: image.naturalHeight },
  };
}

/**
 * Loads an image the worker viewed from its path, as it is on disk. While
 * another image loads, the previous one stays, and `pending` is true.
 */
export function useViewedImage(
  taskId: string,
  { id, path }: ChatViewedImage,
  reads: ImageReads,
) {
  const controller = useController();

  const [read, setRead] = useState<ImageRead>();

  useEffect(() => {
    let current = true;
    let loading = reads.get(id);

    if (!loading) {
      loading = loadImage(path, (cursor) =>
        controller.tool<FilePage>("app_get_viewed_image", {
          task_id: taskId,
          path,
          ...(cursor && { cursor }),
        }),
      );

      reads.set(id, loading);
      // The next view tries a failed read again.
      loading.catch(() => reads.delete(id));
    }

    loading.then(
      (loaded) => current && setRead({ id, loaded }),
      (error: unknown) =>
        current && setRead({ id, error: errorMessage(error) }),
    );

    return () => {
      current = false;
    };
  }, [controller, taskId, id, path, reads]);

  return { read, pending: read?.id !== id };
}
