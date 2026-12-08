import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import type { ChatVisual } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { isImageVisual } from "../../../../../core/shared/tasks/visual.ts";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { imageSource } from "../../../file-preview/file-format.ts";
import { usePreviewRead } from "../../../file-preview/use-preview-read.ts";
import { useHostFileOpener } from "../../shared/use-task-file-opener.ts";
import type { ShownVisual } from "./visual-export.ts";
import { VisualFrame } from "./visual-frame.tsx";
import { VisualMenu } from "./visual-menu.tsx";

type ChatVisualRowProps = {
  taskId: string;
  item: ChatVisual;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/** The width a version of a visual reported for its lone element. */
type Fit = { file: string; width: number };

/** One version of a visual, read: an image, or HTML or SVG in a frame. */
function VisualContent({
  shown,
  onWidth,
}: {
  shown: ShownVisual;
  onWidth: (width: number) => void;
}) {
  if (isImageVisual(shown.mime_type)) {
    return (
      <img
        className="chat-image"
        src={imageSource({
          path: shown.file,
          content: shown.content,
          mime_type: shown.mime_type,
        })}
        alt={shown.title}
      />
    );
  }

  return (
    <VisualFrame title={shown.title} code={shown.content} onWidth={onWidth} />
  );
}

/**
 * A visual the worker showed, in a card across Chat's width. The panel reads
 * each version's file when Chat shows it, and keeps the previous version
 * while a new one loads. A failed read shows its reason. A lone element that
 * draws narrower than Chat fits the card to its width. The card keeps that
 * width while the element fills a narrower Chat, so it can grow back, and a
 * new version measures again.
 */
export const ChatVisualRow = memo(function ChatVisualRow({
  taskId,
  item,
  arriving,
}: ChatVisualRowProps) {
  const ref = useRef<HTMLElement>(null);

  const read = useMemo(
    () => ({ task_id: taskId, file: item.file }),
    [taskId, item.file],
  );

  const result = usePreviewRead("app_get_visual", read);
  const openFile = useHostFileOpener();

  const { visual, title } = item;

  const shown = useMemo(
    () =>
      result?.status === "ready"
        ? {
            visual,
            title,
            file: result.args.file,
            mime_type: result.page.mime_type,
            content: result.page.content ?? "",
            path: result.page.path,
          }
        : undefined,
    [result, visual, title],
  );

  const [fit, setFit] = useState<Fit>();
  const file = shown?.file;

  const onWidth = useCallback(
    (width: number) => file && setFit({ file, width }),
    [file],
  );

  const width = fit && fit.file === file ? fit.width : undefined;
  // Eases the card from its placeholder to the loaded version or error.
  useAnimatedHeight(ref, `${item.id}:${result?.status}:${file}`, arriving);

  return (
    <article
      ref={ref}
      className="chat-message"
      data-from="worker"
      data-kind="visual"
      data-chat-item={item.id}
      aria-label={`Visual: ${title}`}
      style={
        width
          ? ({ "--visual-width": `${width}px` } as CSSProperties)
          : undefined
      }
    >
      {!result && (
        <div
          className="chat-visual-loading"
          role="status"
          aria-label="Loading visual"
        >
          <LoadingSpinner />
        </div>
      )}
      {result?.status === "error" && (
        <p className="form-error" role="alert">
          {result.message}
        </p>
      )}
      {shown && (
        <>
          <VisualContent shown={shown} onWidth={onWidth} />
          <VisualMenu item={shown} openFile={openFile} />
        </>
      )}
    </article>
  );
});
