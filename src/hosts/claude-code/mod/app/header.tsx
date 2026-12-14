import { canNavigate } from "../../../../panel/app/navigation/pages.ts";
import { connectionTrouble } from "../../../../panel/app/state/connection.ts";
import { projectChoices } from "../../../../panel/app/state/selectors.ts";
import {
  projectGroupName,
  projectScopeName,
} from "../../../../panel/features/projects/selectors.ts";
import { PlanUsageMeter } from "../features/providers/plan-usage-meter.tsx";
import { PendingUpdatesButton } from "../features/tasks/pending-updates-button.tsx";
import { Action } from "../ui/action.tsx";
import { Box, Select, Text } from "../ui/elements.ts";
import { Menu } from "../ui/menu.tsx";
import { isRoomy, view } from "../ui/view.ts";

/** The list's scope, or the service's status when it needs attention. */
function Status() {
  const { state } = view();
  const { connection, conversation, updating } = state;

  if (connectionTrouble(connection)) {
    return (
      <Box flexShrink={1}>
        <Text color="warning" size="footnote">
          {connection}
        </Text>
      </Box>
    );
  }

  // The usual scope goes unsaid where the actions leave no room for it.
  if (conversation && !updating && !isRoomy()) return null;
  const scope = conversation ? "This conversation" : "All conversations";

  return (
    <Box flexShrink={1}>
      <Text dimColor size="footnote" wrap="truncate-end">
        {updating ? "Updates once running turns finish" : scope}
      </Text>
    </Box>
  );
}

/** Chooses the project the panel shows, outside a conversation. */
function ProjectScope() {
  const { controller, state } = view();
  if (!state.projectsLoaded || state.busy) return null;
  const choices = projectChoices(state);

  return (
    <Select
      key="project-scope"
      value={state.project ?? state.repository ?? ""}
      options={[
        { value: "", label: "All projects" },
        ...[...choices].map(([value, project]) => ({
          value,
          label: projectGroupName(value, project),
        })),
      ]}
      onSelect={(value) => {
        const target = choices.get(value);

        controller.run(() =>
          controller.changeProject(target?.repository, target?.project),
        );
      }}
    />
  );
}

/** The panel's scope and main actions. */
export function Header() {
  const { controller, state, showSession, host, event } = view();
  const expanded = event.props.placement === "full";
  const blocked = !state.connected || state.busy;
  const { conversation, repository, projectCandidate } = state;

  return (
    <Box columnGap="sm" alignItems="center" justifyContent="space-between">
      <Box flexDirection="column" flexShrink={1}>
        {conversation ? (
          <Text size="heading" weight="semibold" wrap="truncate-end">
            {projectScopeName(state.project ?? repository, state.projects)}
          </Text>
        ) : (
          <ProjectScope />
        )}
        <Box columnGap={1} alignItems="center">
          <Status />
          <Box flexShrink={0}>
            <PlanUsageMeter />
          </Box>
        </Box>
      </Box>
      <Box columnGap="xs" alignItems="center" flexShrink={0}>
        {conversation && <PendingUpdatesButton />}
        <Action
          id="new-task"
          label={isRoomy() ? "New task" : "New"}
          hotkey="n"
          primary
          disabled={blocked}
          onPress={() => controller.newTasks.open()}
        />
        <Menu
          id="panel"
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
                  onPress: () => showSession(),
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
              onPress: () => host.openPane({ expanded: !expanded }),
            },
            {
              id: "undo",
              label: "Undo",
              disabled: blocked || !controller.undo.canStep("undo"),
              onPress: () => controller.undo.undo(),
            },
            {
              id: "redo",
              label: "Redo",
              disabled: blocked || !controller.undo.canStep("redo"),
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
    </Box>
  );
}
