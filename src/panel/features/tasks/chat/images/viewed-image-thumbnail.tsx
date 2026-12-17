import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { fileName } from "../../../file-preview/file-format.ts";
import { useViewedImage, type ImageReads } from "./use-viewed-image.ts";

type ViewedImageThumbnailProps = {
  taskId: string;
  image: ChatViewedImage;
  reads: ImageReads;
  /** Grows in beside the images already shown. */
  arriving: boolean;
  onOpen: (image: ChatViewedImage) => void;
};

/** A small preview, or why there is none, that opens its image in the gallery. */
export function ViewedImageThumbnail({
  taskId,
  image,
  reads,
  arriving,
  onOpen,
}: ViewedImageThumbnailProps) {
  const { read } = useViewedImage(taskId, image, reads);
  const { error, loaded } = read ?? {};
  const name = fileName(image.path);

  return (
    <button
      type="button"
      className={buttonClass("ghost", { className: "viewed-image" })}
      data-arriving={arriving || undefined}
      aria-label={error ? `Open ${name}. ${error}` : `Open ${name}`}
      onClick={() => onOpen(image)}
    >
      {loaded && <img src={loaded.source} alt="" />}
      {error && (
        <span className="viewed-image-error">
          <Icon name="image-off" size={16} />
          <span className="viewed-image-name text-ellipsis">{name}</span>
          <span className="text-ellipsis">{error}</span>
        </span>
      )}
      {!loaded && !error && <LoadingSpinner />}
    </button>
  );
}
