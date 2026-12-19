import type { RenderChildren } from "claude-code";

import {
  MISSING_CHECKOUTS,
  projectKey,
} from "../../../../../core/shared/projects/project-key.ts";
import {
  projectChoices,
  projectGroupName,
} from "../../../../../panel/features/projects/selectors.ts";
import {
  emptyListText,
  filterCounts,
  listedTask,
  listsReadCompleted,
  matchesFilter,
  unloadedTasks,
  visibleTaskList,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Help, Loading } from "../../ui/feedback.tsx";
import { MARK_COLUMNS } from "../../ui/marked.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { sectionGap, view } from "../../ui/view.ts";
import { FilterSelect, ProjectSelect } from "./list-controls.tsx";
import { openListPage } from "./list-view.ts";
import { GroupHeader, projectGroups, ShowMore } from "./task-groups.tsx";
import { TaskRow } from "./task-row.tsx";

const PAGE_SIZE = 15;
const needsUser = (task: Task) => matchesFilter(task, "attention");

/**
 * The listed tasks in display order, and the rows the list shows. A single
 * project's list leads with tasks that need the user, pinned or not.
 */
export function taskListRows() {
  const { state } = view();
  const list = visibleTaskList(state);
  const scope = state.project ?? state.repository;

  const groups = scope
    ? []
    : projectGroups(list.groups, listsReadCompleted(list.filter));

  const sections = scope
    ? {
        scope,
        needsYou: [...list.pinned, ...list.unpinned].filter(needsUser),
        pinned: list.pinned.filter((task) => !needsUser(task)),
        recent: list.unpinned.filter((task) => !needsUser(task)),
      }
    : undefined;

  const shown = sections
    ? [...sections.needsYou, ...sections.pinned, ...sections.recent]
    : [
        ...list.pinned,
        ...groups.flatMap((group) => (group.open ? group.shown : [])),
      ];

  const { local } = view();
  const key = "task-list:page";

  const scopeKey = JSON.stringify([
    state.scopeVersion,
    state.search,
    list.filter,
  ]);

  const saved = local.get<{ scopeKey: string; page: number }>(key);

  const count = Math.ceil(shown.length / PAGE_SIZE);

  const page = Math.max(
    0,
    Math.min(count - 1, saved?.scopeKey === scopeKey ? saved.page : 0),
  );

  local.hold(key, { scopeKey, page });
  const go = (page: number) => local.navigate(key, { scopeKey, page });

  return {
    ...list,
    groups,
    sections,
    shown: shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    page,
    count,
    go,
  };
}

export type TaskListRows = ReturnType<typeof taskListRows>;

type SectionProps = {
  title: string;
  children: RenderChildren;
};

/** A titled run of rows, such as Pinned, with its title in line with theirs. */
const Section = ({ title, children }: SectionProps) => (
  <Box flexDirection="column">
    <Box
      alignItems="center"
      columnGap="xs"
      paddingLeft={rowInset()}
      paddingRight="xs"
      minHeight={1.4}
    >
      <Box flexGrow={1} flexShrink={1}>
        <Text dimColor size="footnote" weight="medium">
          {title}
        </Text>
      </Box>
    </Box>
    {children}
  </Box>
);

type TaskListBodyProps = {
  rows: TaskListRows;
  /** The selected IDs and how to change them, which turn rows into checkboxes. */
  selection?: { ids: ReadonlySet<string>; pick: (id: string) => void };
};

/**
 * The tasks in scope. A single project lists what needs the user, then pinned
 * and recent tasks. Across projects, pinned tasks come first, then each
 * project's tasks.
 */
function TaskRows({ rows, selection }: TaskListBodyProps) {
  const { controller, state } = view();
  const { sections, filter, shown } = rows;
  const visible = (task: Task) => shown.includes(task);
  const current = listedTask(state);
  const choices = sections ? undefined : projectChoices(state);
  const projectName = (key: string) => projectGroupName(key, choices?.get(key));

  const row = (task: Task, project?: string) => (
    <TaskRow
      task={task}
      current={task.id === current}
      project={project}
      pick={
        selection && {
          picked: selection.ids.has(task.id),
          toggle: () => selection.pick(task.id),
        }
      }
    />
  );

  // Pinned tasks list whatever the filter, so they don't answer it.
  const empty = !rows.unpinned.length &&
    !rows.pinned.some((task) => matchesFilter(task, filter)) && (
      <Empty>{emptyListText(state.search, filter)}</Empty>
    );

  const pinned = (tasks: Task[]) =>
    tasks.some(visible) && (
      <Section title="Pinned">
        {tasks
          .filter(visible)
          .map((task) =>
            row(task, sections ? undefined : projectName(projectKey(task))),
          )}
      </Section>
    );

  if (sections) {
    const { scope } = sections;

    return (
      <Box flexDirection="column" gap={sectionGap()}>
        {sections.needsYou.some(visible) && (
          <Section title="Needs you">
            {sections.needsYou.filter(visible).map((task) => row(task))}
          </Section>
        )}
        {pinned(sections.pinned)}
        {sections.recent.some(visible) && (
          <Section title="Recent">
            {sections.recent.filter(visible).map((task) => row(task))}
          </Section>
        )}
        {empty}
        {rows.page + 1 >= rows.count && listsReadCompleted(filter) && (
          <ShowMore
            id={scope}
            unloaded={unloadedTasks(state)}
            onShowMore={() => controller.readCompletedPaging.showMore(scope)}
          />
        )}
      </Box>
    );
  }

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      {pinned(rows.pinned)}
      {empty}
      {rows.groups
        .filter((group) =>
          group.open && group.shown.length
            ? group.shown.some(visible)
            : rows.page === 0,
        )
        .map((group) => (
          <Box key={group.project} flexDirection="column">
            <GroupHeader
              group={group}
              name={projectName(group.project)}
              target={choices?.get(group.project)}
            />
            {group.open && (
              // In line with the project's name.
              <Box flexDirection="column" paddingLeft={MARK_COLUMNS}>
                {group.project === MISSING_CHECKOUTS && (
                  <Help>
                    These tasks could not be matched to a project because their
                    original folders are missing.
                  </Help>
                )}
                {group.shown.filter(visible).map((task) => row(task))}
                {(!group.shown.length ||
                  group.shown.slice(-1).some(visible)) && (
                  <ShowMore
                    id={group.project}
                    hidden={group.hidden}
                    unloaded={group.unloaded}
                    onShowMore={group.showMore}
                    onShowLess={group.canShowLess ? group.showLess : undefined}
                  />
                )}
              </Box>
            )}
          </Box>
        ))}
    </Box>
  );
}

/** Marks the listed unread tasks read, while the list shows Unread. */
export function MarkAllRead({ rows }: { rows: TaskListRows }) {
  const { controller } = view();

  if (rows.filter !== "unread" || !rows.tasks.some((task) => task.unread)) {
    return null;
  }

  return (
    <Box justifyContent="flex-end">
      <Action
        id="mark-all-read"
        label="Mark all read"
        quiet
        onPress={() => controller.taskActions.unread.markAllRead(rows.tasks)}
      />
    </Box>
  );
}

export function TaskListBody(props: TaskListBodyProps) {
  const { page, count, go } = props.rows;

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      <TaskRows {...props} />
      {count > 1 && (
        <Box alignItems="center" justifyContent="space-between">
          <Action
            id="tasks-prev"
            label="Previous"
            disabled={!page}
            onPress={() => go(page - 1)}
          />
          <Help>{`${page + 1} / ${count}`}</Help>
          <Action
            id="tasks-next"
            label="Next"
            disabled={page + 1 === count}
            onPress={() => go(page + 1)}
          />
        </Box>
      )}
    </Box>
  );
}

/** The list's filters, selection and search. */
function Toolbar({ rows }: { rows: TaskListRows }) {
  const { conversation } = view().state;

  return (
    <Box gap="xs" alignItems="center" flexWrap="wrap">
      {!conversation && <ProjectSelect />}
      <FilterSelect />
      <Box flexGrow={1} gap="xs" justifyContent="flex-end" alignItems="center">
        <Action
          id="select-tasks"
          label="Select"
          quiet
          disabled={!rows.tasks.length}
          onPress={() => openListPage("select")}
        />
        <IconAction
          id="search-tasks"
          icon="search"
          label="Search tasks"
          onPress={() => openListPage("search")}
        />
      </Box>
    </Box>
  );
}

/** The list's main page: what needs the user, then pinned and recent tasks. */
export function TaskList() {
  const { state, controller } = view();
  const rows = taskListRows();
  const empty = !filterCounts(state).all;
  const blocked = !state.connected || state.busy;

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      <Box flexWrap="wrap" gap="xs">
        <Action
          id="new-task"
          label="New task"
          quiet
          disabled={blocked}
          onPress={() => controller.newTasks.open()}
        />
        <Action
          id="projects"
          label="Projects"
          quiet
          disabled={blocked}
          onPress={async () => {
            if (state.conversation) {
              await controller.allChats();
            }

            const now = controller.getSnapshot();

            if (now.page === "tasks" && !now.conversation) {
              controller.manageProjects();
              view().local.hold("page:projects-return", state.conversation);
            }
          }}
        />
      </Box>
      {state.taskListLoading && <Loading label="Loading tasks…" />}
      {!state.taskListLoading && empty && <Empty>No tasks yet.</Empty>}
      {!state.taskListLoading && !empty && (
        <>
          <Toolbar rows={rows} />
          <MarkAllRead rows={rows} />
          <TaskListBody rows={rows} />
        </>
      )}
    </Box>
  );
}
