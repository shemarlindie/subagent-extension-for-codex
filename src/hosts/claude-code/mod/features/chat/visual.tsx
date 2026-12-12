import type { ChatVisual } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { VisualPage } from "../../../../../core/shared/tasks/visual.ts";
import { readPreviewPages } from "../../../../../panel/features/file-preview/read-preview-pages.ts";
import { Card } from "../../ui/card.tsx";
import { Box, Link, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { canDrawImage, FileView } from "../files/file-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";

type VisualProps = { taskId: string; item: ChatVisual };

/** A visual the worker showed: a picture in place, or a link to its page. */
export function Visual({ taskId, item }: VisualProps) {
  const { controller, local } = view();

  const inline = canDrawImage(item.mime_type);
  const key = `preview:visual:${taskId}:${item.file}:${inline}`;

  const read = local.load<VisualPage>(key, async () => {
    const fetchPage = (cursor?: string) =>
      controller.tool<VisualPage>("app_get_visual", {
        task_id: taskId,
        file: item.file,
        ...(cursor ? { cursor } : {}),
      });

    if (inline) return readPreviewPages(fetchPage);
    // The first page gives the verified path. Nothing else needs to stay in memory.
    const { state, path, mime_type } = await fetchPage();

    return { state, path, mime_type };
  });

  const page = read.value;
  const present = page?.state === "present" ? page : undefined;

  return (
    <Card>
      <Box columnGap="sm" justifyContent="space-between">
        <Box flexShrink={1}>
          <Text weight="semibold">{item.title}</Text>
        </Box>
        {present && (
          <Box flexShrink={0}>
            <Link href={fileUrl(present.path)} label="Open" />
          </Box>
        )}
      </Box>
      {read.loading && <Loading />}
      {!read.loading && !page && <Failure>{read.error}</Failure>}
      {page && !present && <Help>This visual is no longer available.</Help>}
      {present && inline && (
        <FileView
          file={{
            path: item.file,
            content: present.content ?? "",
            mime_type: present.mime_type,
          }}
        />
      )}
    </Card>
  );
}
