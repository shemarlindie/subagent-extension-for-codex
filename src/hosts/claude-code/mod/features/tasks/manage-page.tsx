import { canNavigate } from "../../../../../panel/app/navigation/pages.ts";
import {
  percent,
  planUsageMeter,
} from "../../../../../panel/features/providers/plan-usage.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { scopeSubtitle } from "./list-controls.tsx";
import { leaveListPage, openListPage } from "./list-view.ts";
import { pendingUpdateCount } from "./pending-updates-button.tsx";

/** The most-used plan limit, such as "27% used", when the service read it. */
function usageDetail() {
  const { planUsage, host } = view().state;
  const meter = planUsage && planUsageMeter(planUsage, Date.now(), host);

  return meter ? `${percent(meter.top)}% used` : undefined;
}

/** Where the list's less frequent actions live: scope, projects and settings. */
export function ManagePage() {
  const { controller, state, showSession, host, event } = view();
  const { conversation, projectCandidate, planUsage } = state;
  const blocked = !state.connected || state.busy;
  const expanded = event.props.placement === "full";

  const updates = conversation ? pendingUpdateCount() : 0;

  // Scope changes show the new scope's list.
  const changeScope = (change: () => unknown) => async () => {
    openListPage("list");
    await change();
  };

  return (
    <Page
      title="Manage"
      subtitle={scopeSubtitle()}
      backLabel="Tasks"
      onBack={leaveListPage}
      footer={
        <Box columnGap="xs" alignItems="center">
          <Action
            id="manage-undo"
            label="Undo"
            quiet
            disabled={blocked || !controller.undo.canStep("undo")}
            onPress={() => controller.undo.undo()}
          />
          <Action
            id="manage-redo"
            label="Redo"
            quiet
            disabled={blocked || !controller.undo.canStep("redo")}
            onPress={() => controller.undo.redo()}
          />
          <Box flexGrow={1} />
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
        {projectCandidate && (
          <NavRow
            id="manage-allow"
            label="Allow tasks here"
            subtitle={projectCandidate}
            disabled={blocked || !state.scopeKnown}
            onPress={() => controller.projects.add()}
          />
        )}
        {conversation ? (
          <NavRow
            id="manage-all"
            label="All conversations"
            disabled={blocked}
            onPress={changeScope(() => controller.allChats())}
          />
        ) : (
          <NavRow
            id="manage-this"
            label="This conversation"
            disabled={blocked}
            onPress={changeScope(() => showSession())}
          />
        )}
        <NavRow
          id="manage-advanced"
          label="Advanced task"
          disabled={blocked}
          onPress={() => controller.delegate()}
        />
        {canNavigate(state, "projects") && (
          <NavRow
            id="manage-projects"
            label="Projects and worktrees"
            onPress={() => controller.manageProjects()}
          />
        )}
        <NavRow
          id="manage-settings"
          label="Settings"
          disabled={blocked}
          onPress={() => controller.settings()}
        />
        {updates > 0 && (
          <NavRow
            id="manage-updates"
            label="Send worker updates"
            detail={String(updates)}
            disabled={blocked}
            onPress={() => controller.open({ kind: "pending-updates" })}
          />
        )}
        {planUsage && (
          <NavRow
            id="manage-usage"
            label="Plan usage"
            detail={usageDetail()}
            onPress={() => openListPage("usage")}
          />
        )}
      </Box>
    </Page>
  );
}
