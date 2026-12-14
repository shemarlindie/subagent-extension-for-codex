import { MISSING_CHECKOUTS } from "../../../../../core/shared/projects/project-key.ts";
import { READ_COMPLETED_PAGE_SIZE } from "../../../../../core/shared/tasks/read-completed-pages.ts";
import type { Project } from "../../../../../panel/app/state/types.ts";
import { projectArchive } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import {
  COLLAPSED_PROJECTS_KEY,
  pagedGroups,
} from "../../../../../panel/features/tasks/list/paged-groups.ts";
import {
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
import { Loading } from "../../ui/feedback.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";

/** Project groups share the panel's paging rules and keep the pane's own limits. */
export function projectGroups(groups: ProjectTasks[], countsUnloaded: boolean) {
  const { state, local, controller, storage } = view();
  const key = (project: string) => `group-limit:${project}`;

  return pagedGroups(groups, state.search, listedTask(state), {
    overrides: storedStrings(COLLAPSED_PROJECTS_KEY, storage),
    limit: (project) => local.get<number>(key(project)),
    setLimit: (project, limit) => local.set(key(project), limit),
    unloaded: (project) => (countsUnloaded ? unloadedTasks(state, project) : 0),
    loadMore: (project) => controller.readCompletedPaging.showMore(project),
  });
}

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

type GroupHeaderProps = {
  group: ReturnType<typeof projectGroups>[number];
  name: string;
  target?: Project;
};

/** A project's name and count, which collapse its tasks. */
export function GroupHeader({ group, name, target }: GroupHeaderProps) {
  const { controller, state, storage, host, local } = view();
  const { project, tasks, unloaded, open } = group;

  const toggle = () => {
    const overrides = storedStrings(COLLAPSED_PROJECTS_KEY, storage);
    if (!overrides.delete(project)) overrides.add(project);
    saveStrings(COLLAPSED_PROJECTS_KEY, overrides, storage);
    host.redraw();
  };

  const key = "page:project-actions";
  const expanded = local.get(key) === project;
  const close = () => local.set(key, undefined);

  return (
    <Box flexDirection="column">
      <Box alignItems="center">
        <Box flexGrow={1} flexShrink={1} flexDirection="column">
          <RowButton
            id={`group-${project}`}
            label={disclosureLabel(name, open)}
            onPress={toggle}
          >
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
          <IconAction
            id={`group-actions-${project}`}
            label={expanded ? "Hide project actions" : "Project actions"}
            icon={expanded ? "close" : "more"}
            onPress={expanded ? close : () => local.set(key, project)}
          />
        )}
      </Box>
      {expanded && (
        <Box columnGap="xs" flexWrap="wrap">
          {target && (
            <Action
              id={`group-${project}-only`}
              label="Show only"
              quiet
              onPress={() => {
                close();

                return controller.changeProject(
                  target.repository,
                  target.project,
                );
              }}
            />
          )}
          {projectArchive(controller, state, project).map(
            ({ id, label, disabled, run }) => (
              <Action
                id={`group-${project}-${id}`}
                label={label}
                quiet
                disabled={disabled || state.busy}
                onPress={() => {
                  close();

                  return run();
                }}
              />
            ),
          )}
        </Box>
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
