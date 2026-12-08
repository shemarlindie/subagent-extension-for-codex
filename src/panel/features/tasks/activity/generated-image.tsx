import { Collapsible } from "@base-ui/react/collapsible";

import {
  Button,
  buttonClass,
} from "../../../shared/components/button/button.tsx";
import { Chevron } from "../../../shared/components/chevron.tsx";
import { FilePreview } from "../../file-preview/file-preview.tsx";
import { GeneratedImageContent } from "../shared/generated-image-content.tsx";
import { useGeneratedImage } from "../shared/use-generated-image.ts";

type GeneratedImageProps = {
  taskId: string;
  toolId: string;
  /** The path the tool recorded, which names the file. */
  path: string;
};

/**
 * A worker's generated image in its Activity row: a preview that folds and
 * loads when opened, Download, and Open where the host can open files. A
 * failed action shows its reason in the row.
 */
export function GeneratedImage({ taskId, toolId, path }: GeneratedImageProps) {
  const { read, note, saving, opening, download, open } = useGeneratedImage(
    taskId,
    toolId,
    path,
  );

  return (
    <Collapsible.Root className="generated-image">
      <div className="generated-image-actions">
        <Collapsible.Trigger
          className={buttonClass("text", {
            className: "disclosure-toggle",
          })}
        >
          Preview
          <Chevron size={9} />
        </Collapsible.Trigger>
        <Button
          variant="text"
          aria-busy={saving || undefined}
          onClick={download}
        >
          Download
        </Button>
        {open && (
          <Button
            variant="text"
            aria-busy={opening || undefined}
            onClick={open}
          >
            Open
          </Button>
        )}
      </div>
      {note && (
        <p className="form-error" role="alert">
          {note}
        </p>
      )}
      <Collapsible.Panel className="collapse-panel">
        <GeneratedImageContent read={read}>
          {(image) => <FilePreview file={{ path, ...image }} />}
        </GeneratedImageContent>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
