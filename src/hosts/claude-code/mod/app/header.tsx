import { projectScopeName } from "../../../../panel/features/projects/selectors.ts";
import { filterCounts } from "../../../../panel/features/tasks/list/selectors.ts";
import { scopeSubtitle } from "../features/tasks/list-controls.tsx";
import { openListPage } from "../features/tasks/list-view.ts";
import { PendingUpdatesButton } from "../features/tasks/pending-updates-button.tsx";
import { Heading } from "../layout/page.tsx";
import { IconAction } from "../ui/action.tsx";
import { Box } from "../ui/elements.ts";
import { view } from "../ui/view.ts";

/** What the list covers, or the service's status when it needs attention. */
function statusText() {
  const { conversation, updating } = view().state;

  if (updating) return "Updates once running turns finish";

  return conversation ? scopeSubtitle() : "All conversations";
}

/**
 * The task list's title, scope and main actions. Outside a conversation it
 * names the project shown and leads back to the conversation.
 */
export function Header() {
  const { state, showSession } = view();
  const { conversation, project, repository, projects } = state;

  return (
    <Heading
      title={
        conversation
          ? "Delegated Work"
          : projectScopeName(project ?? repository, projects)
      }
      subtitle={statusText()}
      back={
        conversation
          ? undefined
          : {
              id: "list-back",
              label: "This conversation",
              disabled: state.busy,
              onPress: () => showSession(),
            }
      }
      actions={
        <Box columnGap="xs" alignItems="center" flexShrink={0}>
          {conversation && <PendingUpdatesButton />}
          {(state.taskListLoading || filterCounts(state).all > 0) && (
            <IconAction
              id="search-tasks"
              icon="search"
              label="Search tasks"
              onPress={() => openListPage("search")}
            />
          )}
          <IconAction
            id="list-manage"
            icon="more"
            label="Manage"
            onPress={() => openListPage("manage")}
          />
        </Box>
      }
    />
  );
}
