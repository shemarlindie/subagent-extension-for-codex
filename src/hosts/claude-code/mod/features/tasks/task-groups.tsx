import { READ_COMPLETED_PAGE_SIZE } from "../../../../../core/shared/tasks/read-completed-pages.ts";
import { projectArchive } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import {
  GROUP_ROW_LIMIT,
  groupRows,
  groupSignals,
  listedTask,
  tasksByProject,
  unloadedTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { DisclosureRow } from "../../ui/disclosure.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box } from "../../ui/elements.ts";
import { Loading } from "../../ui/feedback.tsx";
import { MARK_COLUMNS } from "../../ui/marked.tsx";
import { Menu } from "../../ui/menu.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";

const COLLAPSED_KEY = "dw_collapsed_projects";

/** The projects whose groups the user collapsed, kept across sessions. */
function collapsedProjects() {
  const { storage, host } = view();

  const collapsed = new Set<string>(
    JSON.parse(storage.getItem(COLLAPSED_KEY) ?? "[]") as string[],
  );

  return {
    has: (repository: string) => collapsed.has(repository),
    toggle(repository: string) {
      if (!collapsed.delete(repository)) collapsed.add(repository);
      storage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
      host.redraw();
    },
  };
}

const limitKey = (repository: string) => `group-limit:${repository}`;

/** Each project's rows, as many as its group shows, and how to show more. */
export function projectGroups(tasks: Task[], countsUnloaded: boolean) {
  const { state, local, controller } = view();
  const groups = tasksByProject(tasks);
  const capped = !state.search && groups.length > 1;
  const collapsed = collapsedProjects();

  return groups.map(({ repository, tasks }) => {
    const limit = local.get(limitKey(repository), GROUP_ROW_LIMIT);
    const current = listedTask(state);

    const rows = capped
      ? groupRows(tasks, current, limit)
      : { shown: tasks, hidden: [] };

    const unloaded = countsUnloaded ? unloadedTasks(state, repository) : 0;

    return {
      repository,
      tasks,
      ...rows,
      unloaded,
      open: !collapsed.has(repository),
      toggle: () => collapsed.toggle(repository),
      canShowLess:
        capped &&
        limit > GROUP_ROW_LIMIT &&
        groupRows(tasks, current).hidden.length > 0,
      showMore: () => {
        local.set(limitKey(repository), limit + READ_COMPLETED_PAGE_SIZE);

        if (unloaded && rows.hidden.length < READ_COMPLETED_PAGE_SIZE) {
          controller.readCompletedPaging.showMore(repository);
        }
      },
      showLess: () => local.set(limitKey(repository), GROUP_ROW_LIMIT),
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
};

/** A project's name and count, which collapse its tasks. */
export function GroupHeader({ group, name }: GroupHeaderProps) {
  const { controller, state } = view();
  const { repository, tasks, unloaded, open, toggle } = group;

  return (
    <Box alignItems="center">
      <Box flexGrow={1} flexShrink={1} flexDirection="column">
        <RowButton id={`group-${repository}`} label={name} onPress={toggle}>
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
      <Menu
        id={`group-${repository}`}
        items={[
          {
            id: "only",
            label: "Show only",
            onPress: () => controller.changeProject(repository),
          },
          ...projectArchive(controller, state, repository).map(
            ({ run, ...item }) => ({ ...item, onPress: run }),
          ),
        ]}
      />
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
    <Box
      columnGap="sm"
      alignItems="center"
      paddingLeft={MARK_COLUMNS}
      paddingY="xs"
    >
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
