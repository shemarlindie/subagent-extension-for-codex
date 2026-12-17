import { Dialog } from "@base-ui/react/dialog";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { ImageGalleryView } from "./image-gallery-view.tsx";
import type { ImageReads } from "./use-viewed-image.ts";

type ImageGalleryProps = {
  taskId: string;
  images: ChatViewedImage[];
  reads: ImageReads;
  current: ChatViewedImage;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStep: (image: ChatViewedImage) => void;
};

/** A lightbox over the panel for one group of viewed images. */
export function ImageGallery({
  open,
  onOpenChange,
  ...view
}: ImageGalleryProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dialog-overlay" />
        <ImageGalleryView {...view} onClose={() => onOpenChange(false)} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}
