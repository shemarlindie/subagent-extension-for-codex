import { MISSING_CHECKOUTS } from "../../../../../core/shared/projects/project-key.ts";
import {
  projectChoices,
  projectGroupName,
} from "../../../../../panel/features/projects/selectors.ts";
import { projectArchive } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import {
  groupRows,
  groupSignals,
  listedTask,
  unloadedTasks,
  type ProjectTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import {
  saveStrings,
  storedStrings,
} from "../../../../../panel/shared/utils/stored-strings.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { disclosureLabel, DisclosureRow } from "../../ui/disclosure.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box } from "../../ui/elements.ts";
import { RowButton } from "../../ui/row-button.tsx";
import { Tooltip } from "../../ui/tooltip.tsx";
import { isTerminal, view } from "../../ui/view.ts";
import { openProject } from "./list-controls.tsx";
import type { ListBlock } from "./list-pages.ts";
import { taskLines } from "./task-row.tsx";

/** Projects whose group isn't in its default state. Only Missing checkouts starts closed. */
const COLLAPSED_PROJECTS_KEY = "dw_collapsed_projects";

/**
 * Each project's tasks for the all-projects list. When several share it, a
 * long group stops early and View all opens its project. Missing checkouts has
 * no project to open, so it lists every task.
 */
export function projectGroups(groups: ProjectTasks[], countsUnloaded: boolean) {
  const { state, storage } = view();
  const choices = projectChoices(state);
  const overrides = storedStrings(COLLAPSED_PROJECTS_KEY, storage);

  return groups.map(({ project, tasks }) => {
    const target = choices.get(project);
    const capped = target && !state.search && groups.length > 1;
    const unloaded = countsUnloaded ? unloadedTasks(state, project) : 0;
    const open = overrides.has(project) === (project === MISSING_CHECKOUTS);

    const { shown, hidden } = capped
      ? groupRows(tasks, listedTask(state))
      : { shown: tasks, hidden: [] };

    const rows = capped
      ? { tasks: shown, viewAll: hidden.length + unloaded > 0 }
      : { tasks: shown, unloaded, note: project === MISSING_CHECKOUTS };

    return {
      project,
      name: projectGroupName(project, target),
      target,
      tasks,
      hidden,
      total: tasks.length + unloaded,
      open,
      /** The group as the list splits it into pages. */
      block: {
        heading: "group",
        lines: taskLines,
        ...(open ? rows : { tasks: [] }),
      } satisfies ListBlock,
    };
  });
}

export type ProjectGroup = ReturnType<typeof projectGroups>[number];

/** Dots for what hidden tasks hold: unread, needing attention and working. */
function GroupSignals({ tasks }: { tasks: Task[] }) {
  const { attention, working, unread } = groupSignals(tasks);

  return (
    <Box columnGap={1} alignItems="center">
      {unread && <Dot tone="unread" />}
      {attention && <Dot tone="attention" />}
      {working && <Dot tone="working" still />}
    </Box>
  );
}

type ArchiveActionsProps = { project: string; onPicked: () => void };

/** Icons that archive a project's tasks. The terminal names them instead. */
function ArchiveActions({ project, onPicked }: ArchiveActionsProps) {
  const { controller, state } = view();

  return (
    <Box alignItems="center" flexShrink={0} columnGap={isTerminal() ? 1 : 0}>
      {projectArchive(controller, state, project).map(
        ({ id, label, disabled, run }) => {
          const action = {
            id: `group-${project}-${id}`,
            label,
            disabled: disabled || state.busy,
            onPress: () => {
              onPicked();

              return run();
            },
          };

          return isTerminal() ? (
            <Action {...action} quiet />
          ) : (
            <Tooltip id={action.id} text={label}>
              <IconAction {...action} icon={id} />
            </Tooltip>
          );
        },
      )}
    </Box>
  );
}

/** A project's name and count, which collapse its tasks. */
export function GroupHeader({ group }: { group: ProjectGroup }) {
  const { storage, host, local } = view();
  const { project, name, tasks, total, open } = group;

  const toggle = () => {
    const overrides = storedStrings(COLLAPSED_PROJECTS_KEY, storage);
    if (!overrides.delete(project)) overrides.add(project);
    saveStrings(COLLAPSED_PROJECTS_KEY, overrides, storage);
    host.redraw();
  };

  const key = "page:project-actions";
  const expanded = local.get(key) === project;
  const close = () => local.set(key, undefined);
  const actionsLabel = expanded ? "Hide project actions" : "Project actions";

  return (
    <Box alignItems="center">
      <Box flexGrow={1} flexShrink={1} flexDirection="column">
        <RowButton
          id={`group-${project}`}
          label={disclosureLabel(name, open)}
          onPress={toggle}
        >
          <Box columnGap={1} alignItems="center" flexShrink={1}>
            <DisclosureRow
              open={open}
              title={name}
              detail={String(total)}
              oneLine
            />
            {!open && <GroupSignals tasks={tasks} />}
          </Box>
        </RowButton>
      </Box>
      {expanded && <ArchiveActions project={project} onPicked={close} />}
      {project !== MISSING_CHECKOUTS && (
        <Tooltip id={`group-actions-${project}`} text={actionsLabel}>
          <IconAction
            id={`group-actions-${project}`}
            label={actionsLabel}
            icon="more"
            selected={expanded}
            onPress={expanded ? close : () => local.set(key, project)}
          />
        </Tooltip>
      )}
    </Box>
  );
}

/** Opens a project whose group holds more tasks than it shows. */
export const ViewAll = ({ project, target, hidden, total }: ProjectGroup) => (
  <Box columnGap="sm" alignItems="center" paddingY="xs">
    <Action
      id={`all-${project}`}
      label={`View all ${total}`}
      quiet
      onPress={() => openProject(target)}
    />
    <GroupSignals tasks={hidden} />
  </Box>
);
