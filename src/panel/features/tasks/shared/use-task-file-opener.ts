import { useMemo } from "react";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import type { OpenFileLink } from "../../file-preview/markdown/file-link-context.ts";

/**
 * Opens a path in the host's viewer as given, and the viewer decides whether
 * it can. Undefined when the host can't open files. The panel keeps a failure's
 * reason in view until dismissed, since the next refresh clears a plain error.
 */
export function useHostFileOpener(): OpenFileLink | undefined {
  const controller = useController();
  const canOpenFiles = useSnapshot((state) => state.host.canOpenFiles);
  const { transport } = controller;

  return useMemo(() => {
    if (!canOpenFiles || !transport.openFile) return undefined;
    const openFile = transport.openFile.bind(transport);

    return (path: string) =>
      openFile(path).catch((error: unknown) =>
        controller.reportActionFailure(errorMessage(error)),
      );
  }, [controller, transport, canOpenFiles]);
}

/**
 * Opens a file in the task's workspace in the host's viewer, by a
 * workspace-relative or absolute path. Undefined when the host can't open
 * files. The service checks the path, and its reasons name the path.
 */
export function useTaskFileOpener(taskId: string): OpenFileLink | undefined {
  const controller = useController();
  const openHostFile = useHostFileOpener();

  return useMemo(() => {
    if (!openHostFile || !taskId) return undefined;

    return async (path: string) => {
      const opened = await controller
        .tool<{ path: string }>("app_get_task_file_path", {
          task_id: taskId,
          path,
        })
        .catch((error: unknown) =>
          controller.reportActionFailure(errorMessage(error)),
        );

      if (opened) await openHostFile(opened.path);
    };
  }, [controller, openHostFile, taskId]);
}
