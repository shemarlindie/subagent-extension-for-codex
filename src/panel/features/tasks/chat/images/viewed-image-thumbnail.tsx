import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { useViewedImage } from "./use-viewed-image.ts";

type ViewedImageThumbnailProps = {
  taskId: string;
  image: ChatViewedImage;
  onOpen: (image: ChatViewedImage) => void;
};

/** A small preview that opens its image in the gallery. */
export function ViewedImageThumbnail({
  taskId,
  image,
  onOpen,
}: ViewedImageThumbnailProps) {
  const { error, source } = useViewedImage(taskId, image);

  return (
    <button
      type="button"
      className={buttonClass("ghost", { className: "viewed-image" })}
      aria-label={`Open ${image.name}`}
      title={error}
      onClick={() => onOpen(image)}
    >
      {source && <img src={source} alt="" />}
      {error && <Icon name="alert-triangle" size={16} />}
      {!source && !error && <LoadingSpinner />}
    </button>
  );
}
