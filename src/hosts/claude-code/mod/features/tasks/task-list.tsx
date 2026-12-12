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
import { view } from "../../ui/view.ts";
import { listSelection } from "./list-selection.ts";
import { TaskFilters } from "./task-filters.tsx";
import { GroupHeader, projectGroups, ShowMore } from "./task-groups.tsx";
import { TaskRow } from "./task-row.tsx";

/** Moves a pinned task one place up or down among the pinned rows. */
function pinMoves(pinned: Task[], index: number) {
  const { pins } = view().controller.taskActions;
  const task = pinned[index];
  if (!task) return {};

  return {
    ...(index > 0
      ? { up: () => void pins.move(task, pinned[index - 1]?.id) }
      : {}),
    ...(index < pinned.length - 1
      ? { down: () => void pins.move(task, pinned[index + 2]?.id) }
      : {}),
  };
}

/** The tasks in scope: pinned ones first, then the rest by project. */
export function TaskList() {
  const { controller, state } = view();

  if (state.taskListLoading) {
    return (
      <Box flexDirection="column" gap="md">
        <TaskFilters />
        <Loading label="Loading tasks…" />
      </Box>
    );
  }

  const {
    tasks,
    pinned,
    unpinned,
    filter,
    groups: byProject,
  } = visibleTaskList(state);

  const countsUnloaded = listsReadCompleted(filter);
  const groups = projectGroups(byProject, countsUnloaded);
  const { repository } = state;
  const scope = state.project ?? repository;
  const choices = projectChoices(state);

  const projectName = (key: string) =>
    key === MISSING_CHECKOUTS
      ? "Missing checkouts"
      : projectGroupName(key, choices.get(key));

  const shown = [
    ...pinned,
    ...(repository
      ? unpinned
      : groups.flatMap((group) => (group.open ? group.shown : []))),
  ];

  const selection = listSelection(tasks, shown);
  const current = listedTask(state);

  const row = (task: Task, project?: string, moves?: object) => (
    <TaskRow
      task={task}
      current={task.id === current}
      picked={selection.active?.ids.has(task.id)}
      project={project}
      moves={moves}
      onOpen={() => controller.run(() => controller.selection.select(task.id))}
      onPick={() => selection.pick(task.id)}
    />
  );

  const empty = <Empty>{emptyListText(state.search, filter)}</Empty>;

  const rest = () => {
    if (!unpinned.length) {
      return pinned.some((task) => matchesFilter(task, filter)) ? null : empty;
    }

    if (scope) {
      return (
        <Box flexDirection="column">
          {unpinned.map((task) => row(task))}
          {countsUnloaded && (
            <ShowMore
              id={scope}
              unloaded={unloadedTasks(state)}
              onShowMore={() => controller.readCompletedPaging.showMore(scope)}
            />
          )}
        </Box>
      );
    }

    return groups.map((group) => (
      <Box key={group.project} flexDirection="column">
        <GroupHeader
          group={group}
          name={projectName(group.project)}
          target={choices.get(group.project)}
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
    ));
  };

  return (
    <Box flexDirection="column" gap="sm">
      {selection.active ? (
        <SelectionBar selection={selection.active} />
      ) : (
        <TaskFilters />
      )}
      <Box flexDirection="column" gap="sm">
        {pinned.length > 0 && (
          <Box flexDirection="column">
            <Box paddingX="xs" paddingY="xs">
              <Text dimColor size="footnote" weight="medium">
                Pinned
              </Text>
            </Box>
            {pinned.map((task, index) =>
              row(
                task,
                repository ? undefined : projectName(projectKey(task)),
                pinMoves(pinned, index),
              ),
            )}
          </Box>
        )}
        {rest()}
      </Box>
    </Box>
  );
}

type SelectionBarProps = {
  selection: NonNullable<ReturnType<typeof listSelection>["active"]>;
};

/** What the selected tasks allow, in the filters' place while selecting. */
function SelectionBar({ selection }: SelectionBarProps) {
  const { blocked, apply, ids } = selection;
  const unpins = !selection.pinCount && selection.unpinCount > 0;

  const status = [
    `${ids.size} selected`,
    selection.hidden ? `${selection.hidden} hidden` : "",
    selection.notice ?? "",
  ].filter(Boolean);

  // Counts show only when an action skips some of the selection.
  const action = (
    id: "archive" | "read" | "unread" | "pin" | "unpin",
    label: string,
    count: number,
  ) => (
    <Action
      id={`selected-${id}`}
      label={count && count < ids.size ? `${label} (${count})` : label}
      disabled={blocked || !count}
      onPress={() => apply(id)}
    />
  );

  return (
    <Box flexDirection="column" gap="xs">
      <Box columnGap="xs" alignItems="center" minHeight={1.4}>
        <Box flexGrow={1} flexShrink={1}>
          <Text weight="semibold">
            {selection.working ? "Applying…" : status.join(" · ")}
          </Text>
        </Box>
        <Action
          id="selected-shown"
          label={selection.allShown ? "Deselect shown" : "Select all shown"}
          quiet
          disabled={blocked}
          onPress={selection.toggleShown}
        />
        <Action
          id="selected-done"
          label="Done"
          quiet
          onPress={selection.exit}
        />
      </Box>
      <Box columnGap="xs" rowGap="xs" flexWrap="wrap">
        {action("archive", "Archive", selection.archiveCount)}
        {action("read", "Mark read", selection.readCount)}
        {action("unread", "Mark unread", selection.unreadCount)}
        {unpins
          ? action("unpin", "Unpin", selection.unpinCount)
          : action("pin", "Pin", selection.pinCount)}
      </Box>
    </Box>
  );
}
