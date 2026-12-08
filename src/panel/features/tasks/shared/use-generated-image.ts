import { useMemo, useState } from "react";

import type { FilePage } from "../../../../core/shared/attachments/model.ts";
import { useController } from "../../../app/state/controller-context.tsx";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import { useSingleFlight } from "../../../shared/utils/use-single-flight.ts";
import { fileName } from "../../file-preview/file-format.ts";
import { readPreviewPages } from "../../file-preview/use-preview-read.ts";
import { useHostFileOpener } from "./use-task-file-opener.ts";

/** The arguments of the reads for one generated image. */
export type GeneratedImageRead = { task_id: string; tool_id: string };

/**
 * The reads and actions for an image a worker generated. Reads go by tool ID,
 * so the service decides which file that is. `path` names the downloaded file.
 * A failed action leaves its reason in `note`. `open` is undefined where the
 * host can't open files.
 */
export function useGeneratedImage(
  taskId: string,
  toolId: string,
  path: string,
) {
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

  return {
    read,
    note,
    saving,
    opening,
    download: () => runSave(download),
    open: openHostFile && (() => runOpen(open)),
  };
}
