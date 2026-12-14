import {
  CONNECTION,
  connectionTrouble,
} from "../../../../panel/app/state/connection.ts";
import { projectScopeName } from "../../../../panel/features/projects/selectors.ts";
import { scopeSubtitle } from "../features/tasks/list-controls.tsx";
import { openListPage } from "../features/tasks/list-view.ts";
import { PendingUpdatesButton } from "../features/tasks/pending-updates-button.tsx";
import { backGap } from "../layout/page.tsx";
import { IconAction } from "../ui/action.tsx";
import { Box, Text } from "../ui/elements.ts";
import { view } from "../ui/view.ts";

/** What the list covers, or the service's status when it needs attention. */
function statusText() {
  const { connection, conversation, updating } = view().state;

  if (connection === CONNECTION.reconnecting) {
    return "Service disconnected. Reconnecting…";
  }

  if (connectionTrouble(connection)) return connection;
  if (updating) return "Updates once running turns finish";

  return conversation ? scopeSubtitle() : "All conversations";
}

/** The subtitle, in the warning color while the connection has trouble. */
function Status() {
  const trouble = connectionTrouble(view().state.connection);

  return (
    <Text
      size="footnote"
      wrap="truncate-end"
      {...(trouble ? { color: "warning" } : { dimColor: true })}
    >
      {statusText()}
    </Text>
  );
}

/**
 * The task list's title, scope and main actions. Outside a conversation it
 * names the project shown and leads back to the conversation.
 */
export function Header() {
  const { state, showSession } = view();
  const { conversation, project, repository, projects } = state;

  return (
    <Box columnGap={backGap()} alignItems="center">
      {!conversation && (
        <IconAction
          id="list-back"
          icon="back"
          label="This conversation"
          disabled={state.busy}
          onPress={() => showSession()}
        />
      )}
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Text size="heading" weight="semibold" wrap="truncate-end">
          {conversation
            ? "Delegated Work"
            : projectScopeName(project ?? repository, projects)}
        </Text>
        <Status />
      </Box>
      <Box columnGap="xs" alignItems="center" flexShrink={0}>
        {conversation && <PendingUpdatesButton />}
        <IconAction
          id="list-manage"
          icon="more"
          label="Manage"
          onPress={() => openListPage("manage")}
        />
      </Box>
    </Box>
  );
}
