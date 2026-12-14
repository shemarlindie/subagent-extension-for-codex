import type { RenderChildren } from "claude-code";

import {
  MISSING_CHECKOUTS,
  projectKey,
} from "../../../../../core/shared/projects/project-key.ts";
import { canNavigate } from "../../../../../panel/app/navigation/pages.ts";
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
import { NavRow } from "../../ui/nav-row.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { sectionGap, view } from "../../ui/view.ts";
import { FilterSelect, ProjectSelect } from "./list-controls.tsx";
import { openListPage } from "./list-view.ts";
import { GroupHeader, projectGroups, ShowMore } from "./task-groups.tsx";
import { TaskRow } from "./task-row.tsx";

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

  return { ...list, groups, sections, shown };
}

export type TaskListRows = ReturnType<typeof taskListRows>;

type SectionProps = {
  title: string;
  /** An action at the end of the title's row. */
  action?: RenderChildren;
  children: RenderChildren;
};

/** A titled run of rows, such as Pinned, with its title in line with theirs. */
const Section = ({ title, action, children }: SectionProps) => (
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
      {action}
    </Box>
    {children}
  </Box>
);

type TaskListBodyProps = {
  rows: TaskListRows;
  /** The selected IDs and how to change them, which turn rows into checkboxes. */
  selection?: { ids: ReadonlySet<string>; pick: (id: string) => void };
  /** An action beside the Pinned title. */
  pinnedAction?: RenderChildren;
};

/**
 * The tasks in scope. A single project lists what needs the user, then pinned
 * and recent tasks. Across projects, pinned tasks come first, then each
 * project's tasks.
 */
export function TaskListBody({
  rows,
  selection,
  pinnedAction,
}: TaskListBodyProps) {
  const { controller, state } = view();
  const { sections, filter } = rows;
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
    tasks.length > 0 && (
      <Section title="Pinned" action={pinnedAction}>
        {tasks.map((task) =>
          row(task, sections ? undefined : projectName(projectKey(task))),
        )}
      </Section>
    );

  if (sections) {
    const { scope } = sections;

    return (
      <Box flexDirection="column" gap={sectionGap()}>
        {sections.needsYou.length > 0 && (
          <Section
            title="Needs you"
            action={sections.pinned.length ? undefined : pinnedAction}
          >
            {sections.needsYou.map((task) => row(task))}
          </Section>
        )}
        {pinned(sections.pinned)}
        {sections.recent.length > 0 && (
          <Section title="Recent">
            {sections.recent.map((task) => row(task))}
          </Section>
        )}
        {empty}
        {listsReadCompleted(filter) && (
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
      {rows.groups.map((group) => (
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
              {group.shown.map((task) => row(task))}
              <ShowMore
                id={group.project}
                hidden={group.hidden}
                unloaded={group.unloaded}
                onShowMore={group.showMore}
                onShowLess={group.canShowLess ? group.showLess : undefined}
              />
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

/** What a scope without tasks says, above the quick start. */
function FirstTask() {
  const { controller, state } = view();
  const { conversation, repository } = state;
  const choices = projectChoices(state);
  const scope = state.project ?? repository;

  return (
    <Box flexDirection="column" gap="sm">
      <Text size="heading" weight="semibold">
        Start your first task
      </Text>
      <Text>
        {conversation
          ? "Describe the work below. You can keep chatting here while the worker runs."
          : "Describe the work below to start a task."}
      </Text>
      {canNavigate(state, "projects") && (
        <NavRow
          id="first-task-projects"
          icon="code"
          label="Projects"
          detail={
            scope ? projectGroupName(scope, choices.get(scope)) : undefined
          }
          onPress={() => controller.manageProjects()}
        />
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
  const { state } = view();

  if (state.taskListLoading) return <Loading label="Loading tasks…" />;
  if (state.connected && !filterCounts(state).all) return <FirstTask />;
  const rows = taskListRows();

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      <Toolbar rows={rows} />
      <MarkAllRead rows={rows} />
      <TaskListBody
        rows={rows}
        pinnedAction={
          rows.pinned.length > 1 && (
            <Action
              id="reorder-pins"
              label="Reorder pins"
              quiet
              onPress={() => openListPage("pins")}
            />
          )
        }
      />
    </Box>
  );
}
