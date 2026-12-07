import { memo, useRef } from "react";

import type { ChatImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { fileName } from "../../../file-preview/file-format.ts";
import { GeneratedImage } from "../../shared/generated-image.tsx";

type ChatImageRowProps = {
  taskId: string;
  item: ChatImage;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/** An image the worker generated, shown open in Chat. */
export const ChatImageRow = memo(function ChatImageRow({
  taskId,
  item,
  arriving,
}: ChatImageRowProps) {
  const ref = useRef<HTMLElement>(null);
  useAnimatedHeight(ref, item.id, arriving);

  return (
    <article
      ref={ref}
      className="chat-message"
      data-from="worker"
      data-kind="image"
      data-chat-item={item.id}
      aria-label={`Generated image: ${fileName(item.path)}`}
    >
      <GeneratedImage
        taskId={taskId}
        toolId={item.tool_id}
        path={item.path}
        defaultOpen
      />
    </article>
  );
});
