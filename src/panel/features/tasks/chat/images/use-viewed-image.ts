import { useMemo } from "react";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { usePreviewRead } from "../../../file-preview/use-preview-read.ts";

/**
 * Reads the copy of an image the worker viewed. While another image loads, the
 * previous one stays, and `pending` is true.
 */
export function useViewedImage(taskId: string, { file }: ChatViewedImage) {
  const args = useMemo(() => ({ task_id: taskId, file }), [taskId, file]);
  const read = usePreviewRead("app_get_visual", args);
  const ready = read?.status === "ready" ? read.page : undefined;

  return {
    pending: read?.args !== args,
    error: read?.status === "error" ? read.message : undefined,
    content: ready?.content,
    source: ready && `data:${ready.mime_type};base64,${ready.content ?? ""}`,
  };
}
