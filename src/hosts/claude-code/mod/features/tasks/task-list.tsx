import type { RenderChildren } from "claude-code";

import { projectKey } from "../../../../../core/shared/projects/project-key.ts";
import {
  projectChoices,
  projectGroupName,
} from "../../../../../panel/features/projects/selectors.ts";
import {
  filterCounts,
  listedTask,
  listsReadCompleted,
  matchesFilter,
  unloadedTasks,
  visibleTaskList,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Help, Loading } from "../../ui/feedback.tsx";
import { MARK_COLUMNS } from "../../ui/marked.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { sectionGap, view } from "../../ui/view.ts";
import { emptyText, FilterSelect, ProjectSelect } from "./list-controls.tsx";
import { listHeights, listPages, type ListBlock } from "./list-pages.ts";
import {
  GroupHeader,
  projectGroups,
  ViewAll,
  type ProjectGroup,
} from "./task-groups.tsx";
import { taskLines, TaskRow } from "./task-row.tsx";

const needsUser = (task: Task) => matchesFilter(task, "attention");

/** A titled section, such as Pinned, or a project's group. */
type Block = ListBlock & { key: string } & (
    { title: string; group?: undefined } | { group: ProjectGroup }
  );

/**
 * The listed tasks, split into the page the list shows. A single project's
 * list leads with tasks that need the user, pinned or not. Across projects,
 * pinned tasks come first, then each project's tasks.
 */
export function taskListRows() {
  const { local, state } = view();
  if (state.taskListLoading) return undefined;
  const list = visibleTaskList(state);
  const { filter, pinned, unpinned } = list;
  const scope = state.project ?? state.repository;

  // Until a search is read, its count still covers tasks it doesn't match.
  const countsUnloaded =
    listsReadCompleted(filter) &&
    state.readCompletedPages.search === state.search;

  const choices = projectChoices(state);

  const section = (title: string, tasks: Task[]) => ({
    key: title,
    title,
    heading: "section" as const,
    tasks,
    lines: (task: Task) => {
      const key = projectKey(task);

      return taskLines(
        task,
        scope ? undefined : projectGroupName(key, choices.get(key)),
      );
    },
  });

  const blocks: Block[] = scope
    ? [
        section("Needs you", [...pinned, ...unpinned].filter(needsUser)),
        section(
          "Pinned",
          pinned.filter((task) => !needsUser(task)),
        ),
        {
          ...section(
            "Recent",
            unpinned.filter((task) => !needsUser(task)),
          ),
          key: scope,
          unloaded: countsUnloaded ? unloadedTasks(state) : 0,
        },
      ]
    : [
        section("Pinned", pinned),
        ...projectGroups(list.groups, countsUnloaded).map((group) => ({
          ...group.block,
          key: group.project,
          group,
        })),
      ];

  const pages = listPages(
    blocks.filter(
      ({ group, tasks, unloaded }) => group || tasks.length || unloaded,
    ),
    listHeights(),
  );

  const key = "task-list:page";
  const scopeKey = JSON.stringify([state.scopeVersion, state.search, filter]);
  const saved = local.get<{ scopeKey: string; page: number }>(key);

  const page = Math.max(
    0,
    Math.min(pages.length - 1, saved?.scopeKey === scopeKey ? saved.page : 0),
  );

  local.hold(key, { scopeKey, page });

  // Pinned tasks list whatever the filter, so they don't answer it.
  const empty =
    !unpinned.length &&
    !pinned.some((task) => matchesFilter(task, filter)) &&
    !blocks.some((block) => block.unloaded);

  return {
    filter,
    tasks: list.tasks,
    scope,
    empty,
    parts: pages[page] ?? [],
    page,
    count: pages.length,
    go: (page: number) => local.navigate(key, { scopeKey, page }),
  };
}

type TaskListRows = NonNullable<ReturnType<typeof taskListRows>>;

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

type TaskRowsProps = { rows: TaskListRows };

/** Reads a project's next older tasks when the page reaches them. */
function OlderTasks({ project }: { project: string }) {
  view().controller.readCompletedPaging.showMore(project);

  return (
    <Box paddingX={rowInset()} paddingY="sm">
      <Loading label="Loading older tasks…" />
    </Box>
  );
}

/** The page's sections or project groups. */
export function TaskRows({ rows }: TaskRowsProps) {
  const { state } = view();
  const { parts, empty, filter } = rows;
  const current = listedTask(state);

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      {parts.map(({ block, tasks, pending, last }) => {
        const { key, group } = block;
        const older = pending && <OlderTasks project={key} />;

        const rows = tasks.map((task) => (
          <TaskRow
            task={task}
            current={task.id === current}
            lines={block.lines(task)}
          />
        ));

        if (!group) {
          return (
            <Section key={key} title={block.title}>
              {rows}
              {older}
            </Section>
          );
        }

        return (
          <Box key={key} flexDirection="column">
            <GroupHeader group={group} />
            {group.open && (
              // In line with the project's name.
              <Box flexDirection="column" paddingLeft={MARK_COLUMNS}>
                {block.note && (
                  <Box paddingX={rowInset()} paddingBottom="xs">
                    <Help>
                      These tasks could not be matched to a project because
                      their original folders are missing.
                    </Help>
                  </Box>
                )}
                {rows}
                {older}
                {last && block.viewAll && <ViewAll {...group} />}
              </Box>
            )}
          </Box>
        );
      })}
      {empty && <Empty>{emptyText(state.search, filter)}</Empty>}
    </Box>
  );
}

type ListControlsProps = {
  /** The listed rows, once loaded. */
  rows?: TaskListRows;
  /** The menus, such as the project and filter. */
  children: RenderChildren;
};

/**
 * The list's menus, with Mark all read at the end of their row while the
 * list shows Unread.
 */
export function ListControls({ rows, children }: ListControlsProps) {
  const { controller } = view();

  const unread =
    rows?.filter === "unread" && rows.tasks.some((task) => task.unread);

  return (
    <Box gap="xs" alignItems="center" flexWrap="wrap">
      {children}
      {unread && (
        <Box flexGrow={1} justifyContent="flex-end">
          <Action
            id="mark-all-read"
            label="Mark all read"
            quiet
            onPress={() =>
              controller.taskActions.unread.markAllRead(rows.tasks)
            }
          />
        </Box>
      )}
    </Box>
  );
}

type TaskListProps = {
  /** The listed rows, once loaded. */
  rows: TaskListRows | undefined;
};

/** The list's page buttons. They sit in the footer, so they never move. */
export function Pages({ rows }: TaskListProps) {
  if (!rows || rows.count < 2) return null;
  const { page, count, go } = rows;

  return (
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
  );
}

/** Where tasks come from, while the list has none. */
const NoTasks = () => (
  <Box
    flexDirection="column"
    flexGrow={1}
    justifyContent="center"
    alignItems="center"
    gap="xs"
    paddingX="lg"
  >
    <Text weight="semibold">No tasks yet</Text>
    <Text dimColor size="footnote">
      Ask Claude Code to delegate work, such as “Have Codex fix the failing auth
      tests.” Tasks show here as they start.
    </Text>
  </Box>
);

/** The list's main page: what needs the user, then pinned and recent tasks. */
export function TaskList({ rows }: TaskListProps) {
  const { state } = view();

  if (!rows) return <Loading label="Loading tasks…" />;

  // Outside a conversation, the project menu stays to reach other projects.
  if (!filterCounts(state).all) {
    return state.conversation ? (
      <NoTasks />
    ) : (
      <Box flexDirection="column" gap={sectionGap()}>
        <Box>
          <ProjectSelect />
        </Box>
        <NoTasks />
      </Box>
    );
  }

  return (
    <Box flexDirection="column" gap={sectionGap()}>
      <ListControls rows={rows}>
        {!state.conversation && <ProjectSelect />}
        <FilterSelect />
      </ListControls>
      <TaskRows rows={rows} />
    </Box>
  );
}
