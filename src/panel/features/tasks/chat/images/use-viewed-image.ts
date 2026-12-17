import { useEffect, useState } from "react";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { VisualPage } from "../../../../../core/shared/tasks/visual.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { readPreviewPages } from "../../../file-preview/read-preview-pages.ts";
import type { Size } from "../visual/visual-image.ts";

type LoadedImage = { content: string; source: string; size: Size };

/** A row's images by file, so the gallery reuses what its thumbnails loaded. */
export type ImageReads = Map<string, Promise<LoadedImage>>;

/** A finished load, new each time its image is shown. */
export type ImageRead = {
  file: string;
  loaded?: LoadedImage;
  error?: string;
};

/** Reads a copy and decodes it, so it shows at once and at its own size. */
async function loadImage(read: (cursor?: string) => Promise<VisualPage>) {
  const { mime_type, content = "" } = await readPreviewPages(read);
  const image = new Image();
  image.src = `data:${mime_type};base64,${content}`;
  await image.decode();

  return {
    content,
    source: image.src,
    size: { width: image.naturalWidth, height: image.naturalHeight },
  };
}

/**
 * Loads the copy of an image the worker viewed. While another image loads, the
 * previous one stays, and `pending` is true.
 */
export function useViewedImage(
  taskId: string,
  { file }: ChatViewedImage,
  reads: ImageReads,
) {
  const controller = useController();

  const [read, setRead] = useState<ImageRead>();

  useEffect(() => {
    let current = true;
    let loading = reads.get(file);

    if (!loading) {
      loading = loadImage((cursor) =>
        controller.tool<VisualPage>("app_get_visual", {
          task_id: taskId,
          file,
          ...(cursor && { cursor }),
        }),
      );

      reads.set(file, loading);
      // The next view tries a failed read again.
      loading.catch(() => reads.delete(file));
    }

    loading.then(
      (loaded) => current && setRead({ file, loaded }),
      (error: unknown) =>
        current && setRead({ file, error: errorMessage(error) }),
    );

    return () => {
      current = false;
    };
  }, [controller, taskId, file, reads]);

  return { read, pending: read?.file !== file };
}
