import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { useViewedImage } from "./use-viewed-image.ts";

type ViewedImageThumbnailProps = {
  taskId: string;
  image: ChatViewedImage;
};

/** A small preview of a viewed image. */
export function ViewedImageThumbnail({
  taskId,
  image,
}: ViewedImageThumbnailProps) {
  const { error, source } = useViewedImage(taskId, image);

  return (
    <div
      className="viewed-image"
      role="img"
      aria-label={image.name}
      title={error}
    >
      {source && <img src={source} alt="" />}
      {error && <Icon name="alert-triangle" size={16} />}
      {!source && !error && <LoadingSpinner />}
    </div>
  );
}
