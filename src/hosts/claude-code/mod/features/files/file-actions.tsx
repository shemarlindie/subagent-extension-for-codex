import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Link } from "../../ui/elements.ts";
import { isTerminal, view } from "../../ui/view.ts";
import { fileUrl } from "./worker-markdown.tsx";

type FileActionsProps = { task: Task; path: string; title: string };

/** Only offer paths the service verified for this attachment or visual. */
export function FileActions({ task, path, title }: FileActionsProps) {
  const { controller, host, state } = view();

  return (
    <Box alignItems="center" justifyContent="space-between" flexWrap="wrap">
      {isTerminal() && <Link href={fileUrl(path)} label="Open" />}
      <Action
        id="copy-path"
        icon="copy"
        label="Copy path"
        quiet
        onPress={(surface) => host.copy(path, surface)}
      />
      {state.conversation && (
        <Action
          id="ask-file"
          label="Ask Claude Code"
          disabled={state.busy}
          onPress={() =>
            controller.prepareHandoff(task, { kind: "artifact", path }, title)
          }
        />
      )}
    </Box>
  );
}
