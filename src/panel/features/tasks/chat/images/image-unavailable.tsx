import { Button } from "../../../../shared/components/button/button.tsx";
import { CopyButton } from "../../../../shared/components/copy-button/copy-button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { useHostFileOpener } from "../../shared/use-task-file-opener.ts";
import { FILE_NOT_FOUND } from "./use-viewed-image.ts";

type ImageUnavailableProps = {
  path: string;
  reason: string;
  onClose: () => void;
};

/** Why the gallery can't show an image, with its path to find it by. */
export function ImageUnavailable({
  path,
  reason,
  onClose,
}: ImageUnavailableProps) {
  const openFile = useHostFileOpener();

  /** Closes the gallery first, since it would cover a failure's message. */
  function open() {
    onClose();
    void openFile?.(path);
  }

  return (
    <div className="image-unavailable">
      <p role="alert">{reason}</p>
      <code>{path}</code>
      <div className="image-unavailable-actions">
        {openFile && reason !== FILE_NOT_FOUND && (
          <Button className="file-action" onClick={open}>
            <Icon name="external-link" size={11} />
            Open
          </Button>
        )}
        <CopyButton text={path} label="Copy path" iconSize={11} />
      </div>
    </div>
  );
}
