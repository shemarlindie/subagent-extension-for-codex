import type {
  AttachmentPage,
  FilePage,
} from "../../../core/shared/attachments/model.ts";
import type { ChangedFileContent } from "../../../core/shared/changes/changes.ts";
import type { VisualPage } from "../../../core/shared/tasks/visual.ts";

export type PreviewPages = {
  app_get_attachment: AttachmentPage;
  app_get_visual: VisualPage;
  app_get_viewed_image: FilePage;
  get_changed_file: ChangedFileContent;
};

export type Page = PreviewPages[keyof PreviewPages];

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
