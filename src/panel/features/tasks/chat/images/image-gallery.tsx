import { Dialog } from "@base-ui/react/dialog";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { ImageGalleryView } from "./image-gallery-view.tsx";

type ImageGalleryProps = {
  taskId: string;
  images: ChatViewedImage[];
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
        <Dialog.Popup className="image-gallery">
          <ImageGalleryView {...view} onClose={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
