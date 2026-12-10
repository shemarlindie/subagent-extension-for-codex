import { canNavigate } from "../../../../panel/app/navigation/pages.ts";
import { connectionTrouble } from "../../../../panel/app/state/connection.ts";
import { projectChoices } from "../../../../panel/app/state/selectors.ts";
import { projectDisplayName } from "../../../../panel/features/projects/selectors.ts";
import {
  PlanUsageButton,
  PlanUsageDetails,
} from "../features/providers/plan-usage-meter.tsx";
import { PendingUpdatesButton } from "../features/tasks/pending-updates-button.tsx";
import { projectName } from "../features/tasks/task-list.tsx";
import { Action } from "../ui/action.tsx";
import { Box, Select, Text } from "../ui/elements.ts";
import { MenuButton, MenuItems } from "../ui/menu.tsx";
import { view } from "../ui/view.ts";

const MENU = "panel";

/** The service's status when the connection has trouble or an update waits. */
function ServiceStatus() {
  const { connection, updating } = view().state;

  if (connectionTrouble(connection)) {
    return <Text color="warning">{connection}</Text>;
  }

  return updating ? (
    <Text dimColor>Updates once running turns finish</Text>
  ) : null;
}

/** Chooses the project the panel shows, outside a conversation. */
function ProjectScope() {
  const { controller, state } = view();
  if (!state.projectsLoaded || state.busy) return null;

  return (
    <Select
      key="project-scope"
      label="Project"
      value={state.repository ?? ""}
      options={[
        { value: "", label: "All projects" },
        ...projectChoices(state).map((project) => ({
          value: project.repository,
          label: projectDisplayName(project),
        })),
      ]}
      onSelect={(value) =>
        controller.run(() => controller.changeProject(value || undefined))
      }
    />
  );
}

/** The panel's scope and main actions. */
export function Header() {
  const { controller, state, rescope, host, event } = view();
  const expanded = event.props.placement === "full";
  const blocked = !state.connected || state.busy;
  const { conversation, repository, projectCandidate } = state;

  return (
    <Box flexDirection="column">
      <Box columnGap={1} justifyContent="space-between">
        <Box columnGap={1} flexShrink={1}>
          {conversation ? (
            <Text bold wrap="truncate-end">
              {repository ? projectName(repository) : "All projects"}
            </Text>
          ) : (
            <ProjectScope />
          )}
          <ServiceStatus />
        </Box>
        <Box columnGap={1}>
          {conversation && <PendingUpdatesButton />}
          <PlanUsageButton />
          <Action
            id="new-task"
            label="New task"
            hotkey="n"
            disabled={blocked}
            onPress={() => controller.newTasks.open()}
          />
          <MenuButton id={MENU} />
        </Box>
      </Box>
      <PlanUsageDetails />
      <MenuItems
        id={MENU}
        items={[
          ...(projectCandidate
            ? [
                {
                  id: "allow",
                  label: "Allow tasks here",
                  disabled: blocked || !state.scopeKnown,
                  onPress: () => controller.projects.add(),
                },
              ]
            : []),
          {
            id: "advanced",
            label: "Advanced task…",
            disabled: blocked,
            onPress: () => controller.delegate(),
          },
          conversation
            ? {
                id: "all",
                label: "All conversations",
                disabled: blocked,
                onPress: () => controller.allChats(),
              }
            : {
                id: "this",
                label: "This conversation",
                disabled: blocked,
                onPress: rescope,
              },
          ...(canNavigate(state, "projects")
            ? [
                {
                  id: "projects",
                  label: "Manage projects…",
                  onPress: () => controller.manageProjects(),
                },
              ]
            : []),
          {
            id: "expand",
            label: expanded ? "Dock" : "Expand",
            onPress: () => host.setExpanded(!expanded),
          },
          {
            id: "undo",
            label: "Undo",
            disabled: blocked,
            onPress: () => controller.undo.undo(),
          },
          {
            id: "redo",
            label: "Redo",
            disabled: blocked,
            onPress: () => controller.undo.redo(),
          },
          {
            id: "settings",
            label: "Settings",
            disabled: blocked,
            onPress: () => controller.settings(),
          },
        ]}
      />
    </Box>
  );
}
