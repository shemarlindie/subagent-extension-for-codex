import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { useViewedImage, type ImageReads } from "./use-viewed-image.ts";

type ViewedImageThumbnailProps = {
  taskId: string;
  image: ChatViewedImage;
  reads: ImageReads;
  /** Grows in beside the images already shown. */
  arriving: boolean;
  onOpen: (image: ChatViewedImage) => void;
};

/** A small preview that opens its image in the gallery. */
export function ViewedImageThumbnail({
  taskId,
  image,
  reads,
  arriving,
  onOpen,
}: ViewedImageThumbnailProps) {
  const { read } = useViewedImage(taskId, image, reads);
  const { error, loaded } = read ?? {};

  return (
    <button
      type="button"
      className={buttonClass("ghost", { className: "viewed-image" })}
      data-arriving={arriving || undefined}
      aria-label={`Open ${image.name}`}
      title={error}
      onClick={() => onOpen(image)}
    >
      {loaded && <img src={loaded.source} alt="" />}
      {error && <Icon name="alert-triangle" size={16} />}
      {!loaded && !error && <LoadingSpinner />}
    </button>
  );
}
