import { Dialog } from "@base-ui/react/dialog";
import {
  useRef,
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
import { base64Bytes } from "../visual/visual-image.ts";
import { ImageZoomControls } from "./image-zoom-controls.tsx";
import { useImageZoom } from "./use-image-zoom.ts";
import { useViewedImage, type ImageReads } from "./use-viewed-image.ts";

type ImageGalleryViewProps = {
  taskId: string;
  images: ChatViewedImage[];
  reads: ImageReads;
  current: ChatViewedImage;
  onStep: (image: ChatViewedImage) => void;
  onClose: () => void;
};

/** The gallery's popup: the current image, with its position, zoom, download and close controls. */
export function ImageGalleryView({
  taskId,
  images,
  reads,
  current,
  onStep,
  onClose,
}: ImageGalleryViewProps) {
  const controller = useController();
  const popup = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<string>();

  const { read, pending } = useViewedImage(taskId, current, reads);
  const { error, loaded } = read ?? {};
  const { zoom, width, zoomTo } = useImageZoom(stage, read);
  const index = images.findIndex(({ id }) => id === current.id);

  function show(image: ChatViewedImage) {
    setNote(undefined);
    onStep(image);
  }

  function keyDown(event: KeyboardEvent) {
    const { key, altKey, ctrlKey, metaKey } = event;
    if (altKey || ctrlKey || metaKey) return;

    const offset = { ArrowLeft: -1, ArrowRight: 1 }[key];
    const next = offset && images.at((index + offset) % images.length);
    if (next && next !== current) show(next);

    const { smaller, larger, fit } = zoom;
    const percent = { "-": smaller, "+": larger, "=": larger, 0: fit }[key];
    if (percent) zoomTo(percent);
  }

  /** Closes on a click beside the image, as on a backdrop. */
  function closeOutside(event: MouseEvent) {
    if (event.target === event.currentTarget) onClose();
  }

  async function download() {
    if (pending || !loaded) return;
    const { name, mime_type: type } = current;
    setNote(undefined);

    try {
      const file = new File([base64Bytes(loaded.content)], name, { type });
      setNote(await saveProblem(controller.transport, file));
    } catch (error) {
      setNote(errorMessage(error));
    }
  }

  return (
    <Dialog.Popup
      ref={popup}
      className="image-gallery"
      initialFocus={popup}
      onKeyDown={keyDown}
      onClick={closeOutside}
    >
      <div
        ref={stage}
        className="image-gallery-stage"
        aria-busy={pending || undefined}
        onClick={closeOutside}
      >
        {loaded && (
          <img
            src={loaded.source}
            alt={current.name}
            draggable={false}
            style={
              {
                "--width": loaded.size.width,
                "--height": loaded.size.height,
                width,
              } as CSSProperties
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
      {note && (
        <p className="image-gallery-note form-error" role="alert">
          {note}
        </p>
      )}
      {/* Unavailable buttons keep focus, so the arrow keys still step. */}
      <footer className="image-gallery-bar">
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
        <ImageZoomControls zoom={zoom} disabled={!loaded} onZoom={zoomTo} />
        <IconButton
          className="toolbar-icon-button"
          label="Download"
          icon="download"
          size={12}
          aria-disabled={pending || !loaded}
          onClick={() => void download()}
        />
        <Dialog.Close
          className={buttonClass("ghost", { className: "toolbar-icon-button" })}
          aria-label="Close"
        >
          <Icon name="close" size={10} />
        </Dialog.Close>
      </footer>
    </Dialog.Popup>
  );
}
