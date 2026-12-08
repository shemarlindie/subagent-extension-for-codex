import { memo, useRef } from "react";

import type { ChatImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { fileName, imageSource } from "../../../file-preview/file-format.ts";
import { GeneratedImageContent } from "../../shared/generated-image-content.tsx";
import { useGeneratedImage } from "../../shared/use-generated-image.ts";
import { ChatImageMenu } from "./chat-image-menu.tsx";

type ChatImageRowProps = {
  taskId: string;
  item: ChatImage;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/** An image the worker generated, in a card like a visual's. */
export const ChatImageRow = memo(function ChatImageRow({
  taskId,
  item,
  arriving,
}: ChatImageRowProps) {
  const ref = useRef<HTMLElement>(null);
  const { path } = item;
  const name = fileName(path);

  const { read, note, download, open } = useGeneratedImage(
    taskId,
    item.tool_id,
    path,
  );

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
      <GeneratedImageContent read={read}>
        {(image) => (
          <img
            className="chat-image"
            src={imageSource({ path, ...image })}
            alt={name}
          />
        )}
      </GeneratedImageContent>
      <ChatImageMenu download={download} open={open} note={note} />
    </article>
  );
});
