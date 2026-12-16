import { Dialog } from "@base-ui/react/dialog";
import {
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { IconButton } from "../../../../shared/components/button/icon-button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { StepNav } from "../../../../shared/components/step-nav/step-nav.tsx";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { saveProblem } from "../visual/visual-export.ts";
import { base64Bytes, type Size } from "../visual/visual-image.ts";
import { useViewedImage } from "./use-viewed-image.ts";

/** Percentages of the size that fits the gallery. */
const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];
const FIT = ZOOM_STEPS.indexOf(100);

type ImageGalleryViewProps = {
  taskId: string;
  images: ChatViewedImage[];
  current: ChatViewedImage;
  onStep: (image: ChatViewedImage) => void;
  onClose: () => void;
};

/** The current image, with its position, zoom, download and close controls. */
export function ImageGalleryView({
  taskId,
  images,
  current,
  onStep,
  onClose,
}: ImageGalleryViewProps) {
  const controller = useController();
  const [zoom, setZoom] = useState(FIT);
  const [size, setSize] = useState<Size>();
  const [note, setNote] = useState<string>();

  const { pending, error, content, source } = useViewedImage(taskId, current);
  const index = images.findIndex(({ id }) => id === current.id);

  function show(image: ChatViewedImage) {
    setZoom(FIT);
    setNote(undefined);
    onStep(image);
  }

  function keyDown(event: KeyboardEvent) {
    const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = offset && images.at((index + offset) % images.length);
    if (next && next !== current) show(next);
  }

  /** Closes on a click beside the image, as on a backdrop. */
  function closeOutside(event: MouseEvent) {
    if (event.target === event.currentTarget) onClose();
  }

  async function download(data: string) {
    const { name, mime_type: type } = current;
    setNote(undefined);

    try {
      const file = new File([base64Bytes(data)], name, { type });
      setNote(await saveProblem(controller.transport, file));
    } catch (error) {
      setNote(errorMessage(error));
    }
  }

  return (
    <div className="image-gallery-view" onKeyDown={keyDown}>
      <header className="image-gallery-bar">
        <Dialog.Title className="image-gallery-name text-ellipsis">
          {current.name}
        </Dialog.Title>
        <StepNav
          label="Viewed images"
          noun="image"
          index={index}
          items={images}
          onStep={show}
        />
        <div className="image-gallery-zoom" role="group" aria-label="Zoom">
          <IconButton
            className="toolbar-icon-button"
            label="Zoom out"
            icon="minus"
            size={12}
            disabled={zoom === 0}
            onClick={() => setZoom(zoom - 1)}
          />
          <output>{ZOOM_STEPS[zoom]}%</output>
          <IconButton
            className="toolbar-icon-button"
            label="Zoom in"
            icon="plus"
            size={12}
            disabled={zoom === ZOOM_STEPS.length - 1}
            onClick={() => setZoom(zoom + 1)}
          />
        </div>
        <IconButton
          className="toolbar-icon-button"
          label="Download"
          icon="download"
          size={14}
          disabled={pending || content === undefined}
          onClick={() => content !== undefined && void download(content)}
        />
        <Dialog.Close
          className={buttonClass("ghost", { className: "toolbar-icon-button" })}
          aria-label="Close"
        >
          <Icon name="close" size={10} />
        </Dialog.Close>
      </header>
      {note && (
        <p className="image-gallery-note form-error" role="alert">
          {note}
        </p>
      )}
      <div
        className="image-gallery-stage"
        aria-busy={pending || undefined}
        onClick={closeOutside}
      >
        {source && (
          <img
            src={source}
            alt={current.name}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              setSize({ width: naturalWidth, height: naturalHeight })
            }
            // Hidden until its size is known, so it never shows unfitted.
            style={
              size
                ? ({
                    "--width": size.width,
                    "--height": size.height,
                    "--zoom": (ZOOM_STEPS[zoom] ?? 100) / 100,
                  } as CSSProperties)
                : { visibility: "hidden" }
            }
          />
        )}
        {error && !pending && (
          <p className="image-gallery-note form-error" role="alert">
            {error}
          </p>
        )}
        {pending && (
          <div className="image-gallery-loading">
            <LoadingSpinner />
          </div>
        )}
      </div>
    </div>
  );
}
