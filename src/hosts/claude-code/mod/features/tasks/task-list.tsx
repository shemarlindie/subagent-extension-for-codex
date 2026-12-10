import { projectDisplayName } from "../../../../../panel/features/projects/selectors.ts";
import {
  effectiveFilter,
  FILTER_LABELS,
  listedTask,
  listsReadCompleted,
  matchesFilter,
  scopedTasks,
  unloadedTasks,
  visibleTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import { isPinned } from "../../../../../panel/features/tasks/pins/pin-order.ts";
import type {
  Filter,
  Task,
} from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { listSelection } from "./list-selection.ts";
import { GroupHeader, projectGroups, ShowMore } from "./task-groups.tsx";
import { TaskRow } from "./task-row.tsx";

const EMPTY_FILTER: Record<Filter, string> = {
  all: "No tasks yet.",
  unread: "You're all caught up.",
  active: "No working tasks.",
  attention: "No tasks need attention.",
  completed: "No finished tasks.",
  failed: "No failed tasks.",
};

/** The project's name, or its folder's when the registry no longer has it. */
export function projectName(repository: string) {
  const project = view().state.projects.find(
    (known) => known.repository === repository,
  );

  return projectDisplayName(project ?? { repository });
}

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

  if (state.taskListLoading) return <Loading label="Loading tasks…" />;
  const tasks = visibleTasks(state);
  const filter = effectiveFilter(state);
  const countsUnloaded = listsReadCompleted(filter);
  const pinned = tasks.filter(isPinned);
  const unpinned = tasks.filter((task) => !isPinned(task));
  const groups = projectGroups(unpinned, countsUnloaded);
  const { repository } = state;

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

  const empty = (
    <Help>
      {state.search
        ? `No tasks match “${state.search}”${filter === "all" ? "" : ` in ${FILTER_LABELS[filter]}`}.`
        : EMPTY_FILTER[filter]}
    </Help>
  );

  const rest = () => {
    if (!unpinned.length) {
      return pinned.some((task) => matchesFilter(task, filter)) ? null : empty;
    }

    if (repository) {
      return [
        ...unpinned.map((task) => row(task)),
        countsUnloaded && (
          <ShowMore
            id={repository}
            unloaded={unloadedTasks(state)}
            onShowMore={() =>
              controller.readCompletedPaging.showMore(repository)
            }
          />
        ),
      ];
    }

    return groups.map((group) => (
      <Box key={group.repository} flexDirection="column">
        <GroupHeader group={group} name={projectName(group.repository)} />
        {group.open && group.shown.map((task) => row(task))}
        {group.open && (
          <ShowMore
            id={group.repository}
            hidden={group.hidden}
            unloaded={group.unloaded}
            onShowMore={group.showMore}
            onShowLess={group.canShowLess ? group.showLess : undefined}
          />
        )}
      </Box>
    ));
  };

  return (
    <Box flexDirection="column">
      <ListHeader tasks={tasks} selection={selection.active} />
      {pinned.length > 0 && (
        <Box flexDirection="column">
          <Text bold>Pinned</Text>
          {pinned.map((task, index) =>
            row(
              task,
              repository ? undefined : projectName(task.repository),
              pinMoves(pinned, index),
            ),
          )}
        </Box>
      )}
      {rest()}
    </Box>
  );
}

type ListHeaderProps = {
  tasks: Task[];
  selection: ReturnType<typeof listSelection>["active"];
};

/** The list's scope and count, or the selection's actions while selecting. */
function ListHeader({ tasks, selection }: ListHeaderProps) {
  const { controller, state } = view();
  if (selection) return <SelectionBar selection={selection} />;
  const filter = effectiveFilter(state);

  const count =
    tasks.length + (listsReadCompleted(filter) ? unloadedTasks(state) : 0);

  const unsearched = { ...state, search: "" };
  const total = scopedTasks(unsearched).length + unloadedTasks(unsearched);
  const narrowed = count < total || Boolean(state.search);
  const unread = filter === "unread" && tasks.some((task) => task.unread);

  return (
    <Box columnGap={2}>
      <Text dimColor>
        {state.conversation ? "This conversation" : "All conversations"}{" "}
        {narrowed ? `${count} of ${total}` : count}
      </Text>
      {unread && (
        <Action
          id="mark-all-read"
          label="Mark all read"
          quiet
          onPress={() => controller.taskActions.unread.markAllRead(tasks)}
        />
      )}
      {narrowed && (!unread || state.search) && (
        <Action
          id="clear-filter"
          label="Clear filter"
          quiet
          onPress={() => {
            controller.setSearch("");
            controller.setFilter("all");
          }}
        />
      )}
    </Box>
  );
}

type SelectionBarProps = {
  selection: NonNullable<ListHeaderProps["selection"]>;
};

/** What the selected tasks allow, with how many each action would change. */
function SelectionBar({ selection }: SelectionBarProps) {
  const { blocked, apply } = selection;
  const unpins = !selection.pinCount && selection.unpinCount > 0;

  const status = [
    `${selection.ids.size} selected`,
    selection.hidden ? `${selection.hidden} hidden` : "",
    selection.notice ?? "",
  ].filter(Boolean);

  const action = (
    id: "archive" | "read" | "unread" | "pin" | "unpin",
    label: string,
    count: number,
  ) => (
    <Action
      id={`selected-${id}`}
      label={count ? `${label} (${count})` : label}
      disabled={blocked || !count}
      onPress={() => apply(id)}
    />
  );

  return (
    <Box flexDirection="column">
      <Text dimColor>
        {selection.working ? "Applying…" : status.join(" · ")}
      </Text>
      <Box columnGap={1} flexWrap="wrap">
        {action("archive", "Archive", selection.archiveCount)}
        {action("read", "Mark read", selection.readCount)}
        {action("unread", "Mark unread", selection.unreadCount)}
        {unpins
          ? action("unpin", "Unpin", selection.unpinCount)
          : action("pin", "Pin", selection.pinCount)}
        <Action
          id="selected-shown"
          label={selection.allShown ? "Deselect shown" : "Select all shown"}
          disabled={blocked}
          onPress={selection.toggleShown}
        />
        <Action id="selected-done" label="Done" onPress={selection.exit} />
      </Box>
    </Box>
  );
}
