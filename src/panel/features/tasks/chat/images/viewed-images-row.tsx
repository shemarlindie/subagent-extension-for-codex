import { Collapsible } from "@base-ui/react/collapsible";
import { memo, useRef, useState } from "react";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LazyBlock } from "../../../../shared/components/lazy-block/lazy-block.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import type { ImageGroup } from "../chat-model.ts";
import { ImageGallery } from "./image-gallery.tsx";
import type { ImageReads } from "./use-viewed-image.ts";
import { ViewedImageThumbnail } from "./viewed-image-thumbnail.tsx";

/** A thumbnail's height with its border, as `viewed-images.css` sets it. */
const THUMBNAIL_HEIGHT = 80;

type ViewedImagesRowProps = {
  taskId: string;
  group: ImageGroup;
  /** Expands a new row into a conversation that is already showing. */
  arriving?: boolean;
};

/** Images the worker viewed one after another, as thumbnails that open a gallery. */
export const ViewedImagesRow = memo(function ViewedImagesRow({
  taskId,
  group: { id, images },
  arriving,
}: ViewedImagesRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [current, setCurrent] = useState(images[0]);
  const [reads] = useState<ImageReads>(() => new Map());
  useAnimatedHeight(ref, `${id}:${images.length}`, arriving);

  function openGallery(image: ChatViewedImage) {
    setCurrent(image);
    setGalleryOpen(true);
  }

  return (
    <Collapsible.Root
      ref={ref}
      className="viewed-images"
      data-chat-item={id}
      defaultOpen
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
          <LazyBlock estimate={THUMBNAIL_HEIGHT}>
            {() => (
              <div className="viewed-images-thumbnails scroll-fade">
                {images.map((image) => (
                  <ViewedImageThumbnail
                    key={image.id}
                    taskId={taskId}
                    image={image}
                    reads={reads}
                    onOpen={openGallery}
                  />
                ))}
              </div>
            )}
          </LazyBlock>
        </div>
      </Collapsible.Panel>
      <ImageGallery
        taskId={taskId}
        images={images}
        reads={reads}
        current={current}
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onStep={setCurrent}
      />
    </Collapsible.Root>
  );
});
