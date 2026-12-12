import { READ_COMPLETED_PAGE_SIZE } from "../../../../../core/shared/tasks/read-completed-pages.ts";
import { projectArchive } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import {
  COLLAPSED_PROJECTS_KEY,
  pagedGroups,
} from "../../../../../panel/features/tasks/list/paged-groups.ts";
import {
  groupSignals,
  listedTask,
  unloadedTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import {
  saveStrings,
  storedStrings,
} from "../../../../../panel/shared/utils/stored-strings.ts";
import { Action } from "../../ui/action.tsx";
import { DisclosureRow } from "../../ui/disclosure.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box } from "../../ui/elements.ts";
import { Loading } from "../../ui/feedback.tsx";
import { Menu } from "../../ui/menu.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";

/** Project groups share the panel's paging rules and keep the pane's own limits. */
export function projectGroups(tasks: Task[], countsUnloaded: boolean) {
  const { state, local, controller, storage } = view();
  const key = (repository: string) => `group-limit:${repository}`;

  return pagedGroups(tasks, state.search, listedTask(state), {
    collapsed: storedStrings(COLLAPSED_PROJECTS_KEY, storage),
    limit: (repository) =>
      local.get<number | undefined>(key(repository), undefined),
    setLimit: (repository, limit) => local.set(key(repository), limit),
    unloaded: (repository) =>
      countsUnloaded ? unloadedTasks(state, repository) : 0,
    loadMore: (repository) =>
      controller.readCompletedPaging.showMore(repository),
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
  const { controller, state, storage, host } = view();
  const { repository, tasks, unloaded, open } = group;

  const toggle = () => {
    const collapsed = storedStrings(COLLAPSED_PROJECTS_KEY, storage);
    if (!collapsed.delete(repository)) collapsed.add(repository);
    saveStrings(COLLAPSED_PROJECTS_KEY, collapsed, storage);
    host.redraw();
  };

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
