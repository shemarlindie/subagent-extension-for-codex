import { memo, useMemo, useRef } from "react";

import type { ChatImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { fileName, imageSource } from "../../../file-preview/file-format.ts";
import { usePreviewRead } from "../../../file-preview/use-preview-read.ts";
import { ChatImageMenu } from "./chat-image-menu.tsx";

type ChatImageRowProps = {
  taskId: string;
  item: ChatImage;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/**
 * An image the worker generated, in a card like a visual's. The service reads
 * it by tool ID, so it decides which file that is. A failed read shows its
 * reason.
 */
export const ChatImageRow = memo(function ChatImageRow({
  taskId,
  item,
  arriving,
}: ChatImageRowProps) {
  const ref = useRef<HTMLElement>(null);
  const { path } = item;
  const name = fileName(path);

  const read = useMemo(
    () => ({ task_id: taskId, tool_id: item.tool_id }),
    [taskId, item.tool_id],
  );

  const result = usePreviewRead("app_get_generated_image", read);
  useAnimatedHeight(ref, item.id, arriving);

  return (
    <article
      ref={ref}
      className="chat-message"
      data-from="worker"
      data-kind="image"
      data-chat-item={item.id}
      aria-label={`Generated image: ${name}`}
    >
      {!result && (
        <div
          className="chat-image-loading"
          role="status"
          aria-label="Loading image"
        >
          <LoadingSpinner />
        </div>
      )}
      {result?.status === "error" && (
        <p className="form-error" role="alert">
          {result.message}
        </p>
      )}
      {result?.status === "ready" && (
        <>
          <img
            className="chat-image"
            src={imageSource({
              path,
              content: result.page.content ?? "",
              mime_type: result.page.mime_type,
            })}
            alt={name}
          />
          <ChatImageMenu path={path} page={result.page} />
        </>
      )}
    </article>
  );
});
