import type { ChatVisual } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { VisualPage } from "../../../../../core/shared/tasks/visual.ts";
import { readPreviewPages } from "../../../../../panel/features/file-preview/read-preview-pages.ts";
import { Box, Link, Text } from "../../ui/elements.ts";
import { Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { FileView } from "../files/file-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";

type VisualProps = { taskId: string; item: ChatVisual };

/** A visual the worker showed: a picture in place, or a link to its page. */
export function Visual({ taskId, item }: VisualProps) {
  const { controller, local } = view();

  const read = local.load(`visual:${taskId}:${item.file}`, () =>
    readPreviewPages((cursor) =>
      controller.tool<VisualPage>("app_get_visual", {
        task_id: taskId,
        file: item.file,
        ...(cursor ? { cursor } : {}),
      }),
    ),
  );

  const content = () => {
    if (read.loading) return <Loading />;
    const page = read.value;
    if (!page) return <Text color="error">{read.error}</Text>;

    if (page.state !== "present") {
      return <Help>This visual is no longer available.</Help>;
    }

    return (
      <Box flexDirection="column">
        {page.mime_type !== "text/html" && (
          <FileView
            file={{
              path: item.file,
              content: page.content ?? "",
              mime_type: page.mime_type,
            }}
          />
        )}
        <Link href={fileUrl(page.path)} label="Open visual" />
      </Box>
    );
  };

  return (
    <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
      <Text bold>{item.title}</Text>
      {content()}
    </Box>
  );
}
