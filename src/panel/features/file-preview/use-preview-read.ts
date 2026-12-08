import { useEffect, useState } from "react";

import type {
  AttachmentPage,
  FilePage,
} from "../../../core/shared/attachments/model.ts";
import type { ChangedFileContent } from "../../../core/shared/changes/changes.ts";
import type { VisualPage } from "../../../core/shared/tasks/visual.ts";
import { useController } from "../../app/state/controller-context.tsx";
import { errorMessage } from "../../shared/utils/error-message.ts";

type PreviewPages = {
  app_get_attachment: AttachmentPage;
  app_get_generated_image: FilePage;
  app_get_visual: VisualPage;
  get_changed_file: ChangedFileContent;
};

type Page = PreviewPages[keyof PreviewPages];

/** Joins a file's pages while its preview is open. A missing file has no content. */
export async function readPreviewPages<P extends Page>(
  read: (cursor?: string) => Promise<P>,
  signal?: AbortSignal,
) {
  let page = await read();
  let content = page.content ?? "";

  while (page.next_cursor) {
    signal?.throwIfAborted();
    page = await read(page.next_cursor);
    content += page.content ?? "";
  }

  const { next_cursor: _, ...last } = page;

  return { ...last, ...(page.state === "present" ? { content } : {}) };
}

type Settled<P extends Page, A> = { args: A } & (
  | { status: "ready"; page: Omit<P, "next_cursor"> }
  | { status: "error"; message: string }
);

/** Keeps the last completed read and its request while the next file loads. */
export function usePreviewRead<
  N extends keyof PreviewPages,
  A extends Record<string, unknown>,
>(tool: N, args: A) {
  const controller = useController();
  const [read, setRead] = useState<Settled<PreviewPages[N], A>>();

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;

    readPreviewPages(
      (cursor) =>
        controller.tool<PreviewPages[N]>(
          tool,
          cursor ? { ...args, cursor } : args,
          signal,
        ),
      signal,
    ).then(
      (page) => !signal.aborted && setRead({ args, status: "ready", page }),
      (error: unknown) =>
        !signal.aborted &&
        setRead({ args, status: "error", message: errorMessage(error) }),
    );

    return () => abort.abort();
  }, [controller, tool, args]);

  return read;
}
