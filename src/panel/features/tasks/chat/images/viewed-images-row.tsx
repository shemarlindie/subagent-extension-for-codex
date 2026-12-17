import { Collapsible } from "@base-ui/react/collapsible";
import { Dialog } from "@base-ui/react/dialog";
import { memo, useRef, useState } from "react";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import type { ImageGroup } from "../chat-model.ts";
import { ImageGallery } from "./image-gallery.tsx";
import { useFollowEnd } from "./use-follow-end.ts";
import type { ImageReads } from "./use-viewed-image.ts";
import { ViewedImageThumbnail } from "./viewed-image-thumbnail.tsx";

type ViewedImagesRowProps = {
  taskId: string;
  group: ImageGroup;
  /** The last row of images in Chat. */
  latest: boolean;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/**
 * Images the worker viewed one after another, as thumbnails that open a
 * gallery. The row is open until a later one starts, then collapses unless the
 * user opened it or one of its images.
 */
export const ViewedImagesRow = memo(function ViewedImagesRow({
  taskId,
  group: { id, images },
  latest,
  arriving,
}: ViewedImagesRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  const thumbnails = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<boolean>();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [current, setCurrent] = useState(images[0]);
  const [reads] = useState<ImageReads>(() => new Map());
  // Images that were there first don't enter one by one.
  const [settled] = useState(arriving ? 0 : images.length);
  const open = chosen ?? latest;
  useAnimatedHeight(ref, id, arriving);
  useFollowEnd(thumbnails, latest && open, images.length);

  function openGallery(image: ChatViewedImage) {
    setCurrent(image);
    setGalleryOpen(true);
    setChosen(true);
  }

  return (
    <Collapsible.Root
      ref={ref}
      className="viewed-images"
      data-chat-item={id}
      open={open}
      onOpenChange={setChosen}
    >
      <Collapsible.Trigger className="viewed-images-trigger">
        <Icon name="image" size={14} />
        {images.length === 1
          ? "Viewed an image"
          : `Viewed ${images.length} images`}
        <Chevron size={9} />
      </Collapsible.Trigger>
      <Collapsible.Panel className="collapse-panel">
        <div className="viewed-images-list">
          <div
            ref={thumbnails}
            className="viewed-images-thumbnails scroll-fade"
          >
            {images.map((image, index) => (
              <ViewedImageThumbnail
                key={image.id}
                taskId={taskId}
                image={image}
                reads={reads}
                arriving={latest && index >= settled}
                onOpen={openGallery}
              />
            ))}
          </div>
        </div>
      </Collapsible.Panel>
      <Dialog.Root open={galleryOpen} onOpenChange={setGalleryOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="dialog-overlay" />
          <ImageGallery
            taskId={taskId}
            images={images}
            reads={reads}
            current={current}
            onStep={setCurrent}
            onClose={() => setGalleryOpen(false)}
          />
        </Dialog.Portal>
      </Dialog.Root>
    </Collapsible.Root>
  );
});
