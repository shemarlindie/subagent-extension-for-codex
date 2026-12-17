import { Dialog } from "@base-ui/react/dialog";
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";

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
import { useImagePan } from "./use-image-pan.ts";
import {
  useViewedImage,
  type ImageRead,
  type ImageReads,
} from "./use-viewed-image.ts";

/** Percentages of the size that fits the gallery. */
const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];
const FIT = ZOOM_STEPS.indexOf(100);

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
  const [zoomed, setZoomed] = useState<{ read: ImageRead; step: number }>();
  const [note, setNote] = useState<string>();
  useImagePan(stage);

  const { read, pending } = useViewedImage(taskId, current, reads);
  const { error, loaded } = read ?? {};
  // Each image starts at the size that fits.
  const zoom = zoomed && zoomed.read === read ? zoomed.step : FIT;
  const index = images.findIndex(({ id }) => id === current.id);

  function show(image: ChatViewedImage) {
    setNote(undefined);
    onStep(image);
  }

  function keyDown(event: KeyboardEvent) {
    const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = offset && images.at((index + offset) % images.length);
    if (next && next !== current) show(next);
  }

  /** Zooms around the middle of the visible part. */
  function zoomTo(step: number) {
    const area = stage.current;
    if (!area || !read?.loaded || !(step in ZOOM_STEPS)) return;
    const { clientWidth, clientHeight } = area;
    const x = (area.scrollLeft + clientWidth / 2) / area.scrollWidth;
    const y = (area.scrollTop + clientHeight / 2) / area.scrollHeight;
    flushSync(() => setZoomed({ read, step }));

    area.scrollTo(
      x * area.scrollWidth - clientWidth / 2,
      y * area.scrollHeight - clientHeight / 2,
    );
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
                "--zoom": (ZOOM_STEPS[zoom] ?? 100) / 100,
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
        <div className="image-gallery-zoom" role="group" aria-label="Zoom">
          <IconButton
            className="toolbar-icon-button"
            label="Zoom out"
            icon="minus"
            size={12}
            aria-disabled={!loaded || zoom === 0}
            onClick={() => zoomTo(zoom - 1)}
          />
          <output>{ZOOM_STEPS[zoom]}%</output>
          <IconButton
            className="toolbar-icon-button"
            label="Zoom in"
            icon="plus"
            size={12}
            aria-disabled={!loaded || zoom === ZOOM_STEPS.length - 1}
            onClick={() => zoomTo(zoom + 1)}
          />
        </div>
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
