import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { parentHost } from "../../../app/parent-host.ts";
import { CONNECTION } from "../../../app/state/connection.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import {
  effectiveFilter,
  FILTER_LABELS,
  listedTask,
  listsReadCompleted,
  matchesFilter,
  projectChoices,
  scopedTasks,
  TASK_LIST_FIELDS,
  unloadedTasks,
  visibleTasks,
} from "../../../app/state/selectors.ts";
import type { Filter, Task } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { LoadingSwap } from "../../../shared/components/loading-skeleton/loading-swap.tsx";
import { useListMotion } from "../../../shared/components/motion/use-list-motion.ts";
import { animateScrollIntoView } from "../../../shared/utils/animate-scroll-into-view.ts";
import { NewTaskRow } from "../../delegation/new-task/new-task-row.tsx";
import { projectDisplayName } from "../../projects/selectors.ts";
import { isPinned } from "../pins/pin-order.ts";
import { PinnedGroup } from "./pinned-group.tsx";
import { ProjectGroups, useProjectGroups } from "./project-groups.tsx";
import { keepRowFocus, visibleRow } from "./row-focus.ts";
import { ShowMoreRow } from "./show-more-row.tsx";
import { TaskListCount } from "./task-list-count.tsx";
import { TaskListScrollbar } from "./task-list-scrollbar.tsx";
import { TaskListSkeleton } from "./task-list-skeleton.tsx";
import { TaskRow } from "./task-row.tsx";
import { TaskSelectionMenu } from "./task-selection-menu.tsx";
import type { RowReorder } from "./use-pinned-reorder.ts";
import { useTaskSelection } from "./use-task-selection.ts";
import {
  useFocusedRow,
  WINDOWED_ROW_LIMIT,
  WindowedRows,
} from "./windowed-rows.tsx";

const EMPTY_FILTER: Record<Filter, string> = {
  all: "No tasks yet.",
  unread: "You're all caught up.",
  active: "No working tasks.",
  attention: "No tasks need attention.",
  completed: "No finished tasks.",
  failed: "No failed tasks.",
};

/**
 * Opens the focused element's context menu, or `menu`'s, on Shift+F10, which
 * Chromium on macOS ignores.
 */
function openContextMenu(
  event: ReactKeyboardEvent<HTMLElement>,
  menu: Element | null = event.target as Element,
) {
  if (event.key !== "F10" || !event.shiftKey) return;

  const { left, bottom } = (event.target as Element).getBoundingClientRect();

  event.preventDefault();

  menu?.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: left,
      clientY: bottom,
    }),
  );
}

export function TaskList() {
  const controller = useController();
  const list = useSnapshot(TASK_LIST_FIELDS);

  const {
    projects,
    connected,
    connection,
    conversation,
    taskListLoading,
    composing,
    scopeVersion,
    panelSettings,
  } = useSnapshot(
    [
      "projects",
      "connected",
      "connection",
      "conversation",
      "taskListLoading",
      "scopeVersion",
      "panelSettings",
    ],
    (state) => ({ composing: Boolean(state.newTask) }),
  );

  const tasks = visibleTasks(list);
  const filter = effectiveFilter(list);
  // The count includes read completed tasks the list hasn't loaded.
  const unloaded = listsReadCompleted(filter) ? unloadedTasks(list) : 0;
  const count = tasks.length + unloaded;
  const unsearched = { ...list, search: "" };
  const total = scopedTasks(unsearched).length + unloadedTasks(unsearched);
  const narrowed = count < total || Boolean(list.search);
  const filterLabel = FILTER_LABELS[filter];

  const projectNames = new Map(
    projectChoices({ projects, repository: list.repository }).map((project) => [
      project.repository,
      projectDisplayName(project),
    ]),
  );

  const projectName = (repository: string) =>
    projectNames.get(repository) ?? projectDisplayName({ repository });

  const current = listedTask(list);
  const pinned = tasks.filter(isPinned);
  const unpinned = tasks.filter((task) => !isPinned(task));

  const projectGroups = useProjectGroups(
    list.repository ? [] : unpinned,
    list.search,
    current,
    (repository) => (unloaded ? unloadedTasks(list, repository) : 0),
    (repository) => controller.readCompletedPaging.showMore(repository),
  );

  const shown = [
    ...pinned,
    ...(list.repository
      ? unpinned
      : projectGroups.groups.flatMap((group) =>
          group.open ? group.shown : [],
        )),
  ];

  const selection = useTaskSelection(
    JSON.stringify([scopeVersion, list.search, list.filter]),
    tasks,
    shown,
  );

  const selecting = selection.ids !== undefined;
  const windowed = tasks.length > WINDOWED_ROW_LIMIT;
  const [focused, trackFocus] = useFocusedRow(windowed);
  const scopeRef = useRef<HTMLSpanElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrolledOnLoad = useRef(false);
  const cancelScroll = useRef<(() => void) | undefined>(undefined);

  const { anchor, exit } = selection;

  const endSelection = useCallback(() => {
    const list = listRef.current;

    if (!list?.contains(list.ownerDocument.activeElement)) {
      const row = list && visibleRow(list, anchor);

      row?.focus({ preventScroll: true });

      if (!row || row.ownerDocument.activeElement !== row) {
        scopeRef.current?.focus({ preventScroll: true });
      }
    }

    exit();
  }, [anchor, exit]);

  // Clicking blank space in the list or its header clears the selection, as in
  // Finder. Menus render in portals, so their clicks reach here from outside.
  const clearOnBlank = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (
      selecting &&
      event.target instanceof Element &&
      event.currentTarget.contains(event.target) &&
      !event.target.closest("button, a, input, [data-task]")
    ) {
      endSelection();
    }
  };

  useEffect(() => {
    if (!selecting) return;

    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        !(event.target instanceof Node)
      ) {
        return;
      }

      if (
        !listRef.current?.contains(event.target) &&
        event.target !== countRef.current
      ) {
        return;
      }

      // Escape closes the selection's context menu first.
      if (listRef.current?.hasAttribute("data-popup-open")) return;

      event.preventDefault();
      endSelection();
    };

    document.addEventListener("keydown", escape);

    return () => document.removeEventListener("keydown", escape);
  }, [selecting, endSelection]);

  // Archiving a row that has focus keeps focus in the list.
  const keepFocus = useCallback(
    (id: string, action: () => Promise<unknown>) =>
      listRef.current
        ? keepRowFocus(listRef.current, id, countRef.current, action)
        : action(),
    [],
  );

  const order = tasks.map((task) => task.id).join();

  // Rows move whole, Archive included.
  useListMotion(listRef, "data-task-row", order);
  useListMotion(listRef, "data-task-group", order);

  // Selection and task data can arrive after mount; scroll once the row exists.
  useLayoutEffect(() => {
    if (scrolledOnLoad.current) return;

    // A long list's rows scroll to it themselves, once it's listed.
    if (windowed) {
      scrolledOnLoad.current = tasks.some((task) => task.id === current);

      return;
    }

    const row = listRef.current?.querySelector<HTMLElement>(
      '[data-task][aria-current="true"]',
    );

    if (!row) return;

    cancelScroll.current = animateScrollIntoView(row);

    scrolledOnLoad.current = true;
  });

  useEffect(
    () => () => {
      cancelScroll.current?.();
      scrolledOnLoad.current = false;
    },
    [],
  );

  // Rows, or the message that replaces them when offline or when nothing matches.
  const renderRows = () => {
    if (!connected) {
      return (
        <p className="help">
          {connection === CONNECTION.hostRequired
            ? `Ask ${parentHost.name} to call ${parentHost.panelTool}. To preview the panel during development, run npm run dev:ui.`
            : "Waiting for the host connection."}
        </p>
      );
    }

    const empty = (
      <p className="help empty-state">
        {list.search
          ? `No tasks match “${list.search}”${filter === "all" ? "" : ` in ${filterLabel}`}.`
          : EMPTY_FILTER[filter]}
      </p>
    );

    if (!tasks.length) return empty;

    const renderRow = (task: Task, project?: string, reorder?: RowReorder) => (
      <TaskRow
        key={task.id}
        task={task}
        current={task.id === current}
        pressed={selection.ids?.has(task.id)}
        disabled={selecting && selection.blocked ? true : undefined}
        project={project}
        reorder={reorder}
        onActivate={selection.clickRow}
        keepFocus={keepFocus}
      />
    );

    // A long list mounts only the rows near view.
    const renderTasks = (rows: Task[]) =>
      windowed ? (
        <WindowedRows
          tasks={rows}
          scrollerRef={listRef}
          keep={[current, focused]}
          reveal={scrolledOnLoad.current ? undefined : current}
          renderRow={renderRow}
        />
      ) : (
        rows.map((task) => renderRow(task))
      );

    const rest = () => {
      // The message would be wrong while a pinned task matches the filter.
      if (!unpinned.length) {
        return pinned.some((task) => matchesFilter(task, filter))
          ? null
          : empty;
      }

      const { repository } = list;

      if (repository) {
        return (
          <>
            {renderTasks(unpinned)}
            {unloaded > 0 && (
              <div className="task-group-footer">
                <ShowMoreRow
                  unloaded={unloaded}
                  loading={list.readCompletedPages.loading === repository}
                  onShowMore={() =>
                    controller.readCompletedPaging.showMore(repository)
                  }
                />
              </div>
            )}
          </>
        );
      }

      // Across projects, each project's tasks sit under their own header.
      return (
        <ProjectGroups
          model={projectGroups}
          projectName={projectName}
          loading={list.readCompletedPages.loading}
          renderRows={renderTasks}
        />
      );
    };

    return (
      <>
        {pinned.length > 0 && (
          <PinnedGroup
            tasks={pinned}
            projectName={list.repository ? undefined : projectName}
            reorderable={!selecting}
            renderRow={renderRow}
          />
        )}
        {rest()}
      </>
    );
  };

  const resetFilters = () => {
    controller.setSearch("");
    controller.setFilter("all");
  };

  // Under Unread, the listed tasks can all be read at once. Without a search
  // to clear, this takes Clear filter's place; the All pill does the same.
  const unreadShown = filter === "unread" && tasks.some((task) => task.unread);
  const clearShown = narrowed && (!unreadShown || Boolean(list.search));

  const markAllRead = () =>
    controller.run(() => controller.taskActions.unread.markAllRead(tasks));

  return (
    <>
      <div className="list-label" onClick={clearOnBlank}>
        <span className="list-scope">
          <span id="scope" ref={scopeRef} tabIndex={-1}>
            {conversation ? "This conversation" : "All conversations"}
          </span>
          <span
            className="list-count"
            ref={countRef}
            tabIndex={-1}
            // Focus lands here after an action, so the selection's menu opens too.
            onKeyDown={
              selecting
                ? (event) => openContextMenu(event, listRef.current)
                : undefined
            }
          >
            <TaskListCount
              loading={taskListLoading}
              shown={count}
              total={total}
              narrowed={narrowed}
              selection={selection}
            />
          </span>
        </span>
        {!selecting && (unreadShown || clearShown) && (
          <span className="list-actions">
            {unreadShown && (
              <Button variant="text" underline onClick={markAllRead}>
                Mark all read
              </Button>
            )}
            {clearShown && (
              <Button variant="text" underline onClick={resetFilters}>
                Clear filter
              </Button>
            )}
          </span>
        )}
      </div>
      <div className="task-list-scroll-area">
        <TaskSelectionMenu
          selection={selection}
          shown={shown.length}
          render={
            <div
              id="task-list"
              ref={listRef}
              data-row-icons={panelSettings.row_icons ? undefined : "hidden"}
              onKeyDown={openContextMenu}
              onClick={clearOnBlank}
              onFocus={trackFocus}
            />
          }
          count={countRef}
        >
          <LoadingSwap
            className="task-list-loading-swap"
            loading={taskListLoading}
            skeleton={<TaskListSkeleton />}
          >
            {taskListLoading ? null : (
              <>
                {composing && <NewTaskRow />}
                {renderRows()}
              </>
            )}
          </LoadingSwap>
        </TaskSelectionMenu>
        {!taskListLoading && <TaskListScrollbar scrollerRef={listRef} />}
      </div>
    </>
  );
}
