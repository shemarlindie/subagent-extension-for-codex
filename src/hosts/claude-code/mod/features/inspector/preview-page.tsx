import { displayTitle } from "../../../../../panel/features/attachments/attachment-display.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { AttachmentContent } from "../attachments/message-attachments.tsx";
import { ChildRows } from "../chat/child-agents.tsx";
import { ReplyActions } from "../chat/outcome.tsx";
import { Visual } from "../chat/visual.tsx";
import { FileActions } from "../files/file-actions.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { closePreview, type Preview } from "./preview.ts";

/** Use recorded content only. A citation is not permission to read a local file. */
export function PreviewPage({ task, item }: { task: Task; item: Preview }) {
  const { state } = view();
  const back = { backLabel: "Back", onBack: closePreview };

  switch (item.kind) {
    case "reply":
      return <ReplyActions task={task} message={item.message} />;
    case "attachment":
      return (
        <Page
          title={displayTitle(item.attachment)}
          subtitle="Attachment"
          {...back}
        >
          <AttachmentContent task={task} attachment={item.attachment} />
        </Page>
      );

    case "child": {
      const child = state.chat?.items.find(
        (row) => row.kind === "child" && row.id === item.id,
      );

      return (
        <Page
          title={item.name}
          subtitle={`Child agent · Turn ${item.turn}`}
          {...back}
        >
          <ChildRows child={child?.kind === "child" ? child : item} />
        </Page>
      );
    }

    case "visual":
      return (
        <Page title={item.title} subtitle="Worker visual" {...back}>
          <Visual task={task} item={item} />
        </Page>
      );
    case "reference":
      return (
        <Page
          title="File reference"
          subtitle={task.title}
          {...back}
          footer={
            <FileActions task={task} path={item.path} message={item.message} />
          }
        >
          <Text weight="medium">{item.path}</Text>
          <WorkerMarkdown
            text={item.message.text}
            folder={task.workspace ?? task.repository}
          />
        </Page>
      );
  }
}
