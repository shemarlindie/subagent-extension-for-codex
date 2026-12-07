import { Collapsible } from "@base-ui/react/collapsible";
import { useMemo, useState } from "react";

import type { FilePage } from "../../../../core/shared/attachments/model.ts";
import { useController } from "../../../app/state/controller-context.tsx";
import {
  Button,
  buttonClass,
} from "../../../shared/components/button/button.tsx";
import { Chevron } from "../../../shared/components/chevron.tsx";
import { LoadingSpinner } from "../../../shared/components/loading-spinner/loading-spinner.tsx";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import { useSingleFlight } from "../../../shared/utils/use-single-flight.ts";
import { fileName } from "../../file-preview/file-format.ts";
import { FilePreview } from "../../file-preview/file-preview.tsx";
import {
  readPreviewPages,
  usePreviewRead,
} from "../../file-preview/use-preview-read.ts";
import { useHostFileOpener } from "./use-task-file-opener.ts";

type ImageRead = { task_id: string; tool_id: string };

type GeneratedImageProps = {
  taskId: string;
  toolId: string;
  /** The path the tool recorded, which names the file. */
  path: string;
  /** Shows the preview at first. */
  defaultOpen?: boolean;
};

/** Reads the image while its preview is open. A failed read shows its reason. */
function ImagePreview({ read, path }: { read: ImageRead; path: string }) {
  const result = usePreviewRead("app_get_generated_image", read);

  if (!result) {
    return (
      <div
        className="generated-image-loading"
        role="status"
        aria-label="Loading image"
      >
        <LoadingSpinner />
      </div>
    );
  }

  if (result.status === "error") {
    return (
      <p className="form-error" role="alert">
        {result.message}
      </p>
    );
  }

  return (
    <FilePreview
      file={{
        path,
        content: result.page.content ?? "",
        mime_type: result.page.mime_type,
      }}
    />
  );
}

/**
 * A worker's generated image: a preview that folds, Download, and Open where
 * the host can open files. Reads go by tool ID, so the service decides which
 * file that is. A failed action shows its reason in the row.
 */
export function GeneratedImage({
  taskId,
  toolId,
  path,
  defaultOpen,
}: GeneratedImageProps) {
  const controller = useController();
  const openHostFile = useHostFileOpener();
  const [note, setNote] = useState<string>();
  const [saving, runSave] = useSingleFlight();
  const [opening, runOpen] = useSingleFlight();

  const read = useMemo(
    () => ({ task_id: taskId, tool_id: toolId }),
    [taskId, toolId],
  );

  /** Clears the last note, then shows the action's failure, if any. */
  const act = (action: () => Promise<void>) => async () => {
    setNote(undefined);
    await action().catch((error: unknown) => setNote(errorMessage(error)));
  };

  const download = act(async () => {
    const page = await readPreviewPages((cursor) =>
      controller.tool<FilePage>(
        "app_get_generated_image",
        cursor ? { ...read, cursor } : read,
      ),
    );

    const bytes = Uint8Array.from(atob(page.content ?? ""), (char) =>
      char.charCodeAt(0),
    );

    const saved = await controller.transport.saveFile(
      new File([bytes], fileName(path), { type: page.mime_type }),
    );

    if (saved === "unsupported") setNote("This host can't save files.");
  });

  const open = act(async () => {
    const { path: file } = await controller.tool<{ path: string }>(
      "app_get_generated_image_path",
      read,
    );

    await openHostFile?.(file);
  });

  return (
    <Collapsible.Root className="generated-image" defaultOpen={defaultOpen}>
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
          onClick={() => runSave(download)}
        >
          Download
        </Button>
        {openHostFile && (
          <Button
            variant="text"
            aria-busy={opening || undefined}
            onClick={() => runOpen(open)}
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
        <ImagePreview read={read} path={path} />
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
