import { MISSING_CHECKOUTS } from "../../../../../core/shared/projects/project-key.ts";
import { READ_COMPLETED_PAGE_SIZE } from "../../../../../core/shared/tasks/read-completed-pages.ts";
import type { Project } from "../../../../../panel/app/state/types.ts";
import { projectArchive } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import {
  GROUP_ROW_LIMIT,
  groupRows,
  groupSignals,
  listedTask,
  unloadedTasks,
  type ProjectTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { DisclosureRow } from "../../ui/disclosure.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box } from "../../ui/elements.ts";
import { Loading } from "../../ui/feedback.tsx";
import { Menu } from "../../ui/menu.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";

const COLLAPSED_KEY = "dw_collapsed_projects";

/** Group visibility overrides. Only Missing checkouts starts closed. */
function collapsedProjects() {
  const { storage, host } = view();

  const collapsed = new Set<string>(
    JSON.parse(storage.getItem(COLLAPSED_KEY) ?? "[]") as string[],
  );

  return {
    isOpen: (project: string) =>
      collapsed.has(project) === (project === MISSING_CHECKOUTS),
    toggle(project: string) {
      if (!collapsed.delete(project)) collapsed.add(project);
      storage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
      host.redraw();
    },
  };
}

const limitKey = (project: string) => `group-limit:${project}`;

/** Each project's rows, as many as its group shows, and how to show more. */
export function projectGroups(groups: ProjectTasks[], countsUnloaded: boolean) {
  const { state, local, controller } = view();

  const capped = !state.search && groups.length > 1;
  const collapsed = collapsedProjects();

  return groups.map(({ project, tasks }) => {
    const limit = local.get(limitKey(project), GROUP_ROW_LIMIT);
    const current = listedTask(state);

    const rows = capped
      ? groupRows(tasks, current, limit)
      : { shown: tasks, hidden: [] };

    const unloaded = countsUnloaded ? unloadedTasks(state, project) : 0;

    return {
      project,
      tasks,
      ...rows,
      unloaded,
      open: collapsed.isOpen(project),
      toggle: () => collapsed.toggle(project),
      canShowLess:
        capped &&
        limit > GROUP_ROW_LIMIT &&
        groupRows(tasks, current).hidden.length > 0,
      showMore: () => {
        local.set(limitKey(project), limit + READ_COMPLETED_PAGE_SIZE);

        if (unloaded && rows.hidden.length < READ_COMPLETED_PAGE_SIZE) {
          controller.readCompletedPaging.showMore(project);
        }
      },
      showLess: () => local.set(limitKey(project), GROUP_ROW_LIMIT),
    };
  });
}

/** Dots for what hidden tasks hold: unread, needing attention and working. */
function GroupSignals({ tasks }: { tasks: Task[] }) {
  const { attention, working, unread } = groupSignals(tasks);

  return (
    <Box columnGap={0.4} alignItems="center">
      {unread && <Dot tone="unread" />}
      {attention && <Dot tone="attention" />}
      {working && <Dot tone="working" still />}
    </Box>
  );
}

type GroupHeaderProps = {
  group: ReturnType<typeof projectGroups>[number];
  name: string;
  target?: Project;
};

/** A project's name and count, which collapse its tasks. */
export function GroupHeader({ group, name, target }: GroupHeaderProps) {
  const { controller, state } = view();
  const { project, tasks, unloaded, open, toggle } = group;

  return (
    <Box alignItems="center">
      <Box flexGrow={1} flexShrink={1} flexDirection="column">
        <RowButton id={`group-${project}`} label={name} onPress={toggle}>
          <Box columnGap={1} alignItems="center">
            <DisclosureRow
              open={open}
              title={name}
              detail={String(tasks.length + unloaded)}
            />
            {!open && <GroupSignals tasks={tasks} />}
          </Box>
        </RowButton>
      </Box>
      {project !== MISSING_CHECKOUTS && (
        <Menu
          id={`group-${project}`}
          items={[
            ...(target
              ? [
                  {
                    id: "only",
                    label: "Show only",
                    onPress: () =>
                      controller.changeProject(
                        target.repository,
                        target.project,
                      ),
                  },
                ]
              : []),
            ...projectArchive(controller, state, project).map(
              ({ run, ...item }) => ({ ...item, onPress: run }),
            ),
          ]}
        />
      )}
    </Box>
  );
}

type ShowMoreProps = {
  id: string;
  hidden?: Task[];
  unloaded: number;
  onShowMore: () => void;
  onShowLess?: () => void;
};

/** Shows a project's next tasks, loading read completed ones as needed. */
export function ShowMore({
  id,
  hidden = [],
  unloaded,
  onShowMore,
  onShowLess,
}: ShowMoreProps) {
  const left = hidden.length + unloaded;
  const count = Math.min(left, READ_COMPLETED_PAGE_SIZE);
  if (!left && !onShowLess) return null;

  if (view().state.readCompletedPages.loading === id) return <Loading />;

  return (
    <Box columnGap="sm" alignItems="center" paddingY="xs">
      {left > 0 && (
        <Action
          id={`more-${id}`}
          label={`Show ${count} more${left > count ? ` · ${left} left` : ""}`}
          quiet
          onPress={onShowMore}
        />
      )}
      {left > 0 && <GroupSignals tasks={hidden} />}
      {onShowLess && (
        <Action
          id={`less-${id}`}
          label="Show less"
          quiet
          onPress={onShowLess}
        />
      )}
    </Box>
  );
}
