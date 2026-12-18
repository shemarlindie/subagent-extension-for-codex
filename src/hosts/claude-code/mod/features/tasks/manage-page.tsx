import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { openAllConversations, scopeSubtitle } from "./list-controls.tsx";
import { leaveListPage, openListPage } from "./list-view.ts";

/** The list's less frequent destinations: scope, archive and settings. */
export function ManagePage() {
  const { controller, state, showSession, host, event } = view();
  const { conversation } = state;
  const blocked = !state.connected || state.busy;
  const expanded = event.props.placement === "full";

  // Scope changes show the new scope's list.
  const changeScope = () => {
    openListPage("list");

    return conversation ? openAllConversations() : showSession();
  };

  return (
    <Page
      title="Manage"
      subtitle={scopeSubtitle()}
      backLabel="Tasks"
      onBack={leaveListPage}
      footer={
        <Box>
          <Action
            id="manage-expand"
            label={expanded ? "Dock" : "Expand"}
            icon="expand-diagonal"
            quiet
            onPress={() => host.openPane({ expanded: !expanded })}
          />
        </Box>
      }
    >
      <Box flexDirection="column">
        <NavRow
          id={conversation ? "manage-all" : "manage-this"}
          label={conversation ? "All conversations" : "This conversation"}
          disabled={blocked}
          onPress={changeScope}
        />
        <NavRow
          id="manage-archived"
          label="Archived tasks"
          onPress={() => openListPage("archived", "manage")}
        />
        <NavRow
          id="manage-settings"
          label="Settings"
          disabled={blocked}
          onPress={() => controller.settings()}
        />
      </Box>
    </Page>
  );
}
