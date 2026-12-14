import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { PageLinks } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Link } from "../../ui/elements.ts";
import { isTerminal, view } from "../../ui/view.ts";
import { fileUrl } from "./worker-markdown.tsx";

type FileActionsProps = { task: Task; path: string } & (
  { title: string } | { message: ConversationMessage }
);

/** A citation hands off the reply. Only verified artifacts can open as files. */
export function FileActions(props: FileActionsProps) {
  const { task, path } = props;
  const reference = "message" in props;
  const { controller, host, state } = view();

  return (
    <PageLinks>
      {!reference && isTerminal() && <Link href={fileUrl(path)} label="Open" />}
      <Action
        id={reference ? "copy-reference" : "copy-path"}
        icon="copy"
        label="Copy path"
        quiet
        onPress={(surface) => host.copy(path, surface)}
      />
      {state.conversation && (
        <Action
          id={reference ? "ask-reference" : "ask-file"}
          label="Ask Claude Code"
          disabled={state.busy}
          onPress={() =>
            controller.prepareHandoff(
              task,
              reference
                ? { kind: "reply", id: props.message.id }
                : { kind: "artifact", path },
              reference ? props.message.text : props.title,
            )
          }
        />
      )}
    </PageLinks>
  );
}
