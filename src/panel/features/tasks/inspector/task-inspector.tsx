import { useLayoutEffect, useRef, useState } from "react";

import { useSnapshot } from "../../../app/state/controller-context.tsx";
import { selectedTask } from "../../../app/state/selectors.ts";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { LoadingSwap } from "../../../shared/components/loading-skeleton/loading-swap.tsx";
import { Notice } from "../../../shared/components/notice/notice.tsx";
import { NewTaskView } from "../../delegation/new-task/new-task-view.tsx";
import { projectApproved } from "../../projects/selectors.ts";
import { ArchivedTaskNotice } from "../archive/archived-task-notice.tsx";
import { EvidenceTabs } from "../evidence/evidence-tabs.tsx";
import { TaskInspectorLoading } from "./task-inspector-loading.tsx";
import { TaskHeaderSkeleton } from "./task-inspector-skeleton.tsx";
import { TaskMenu } from "./task-menu.tsx";
import { TaskTitle } from "./task-title.tsx";
import { useArrivalMotion } from "./use-arrival-motion.ts";
import { useNewTaskMotion } from "./use-new-task-motion.ts";

export function TaskInspector() {
  const { selected, newTask, taskListLoading, task, projectRemoved } =
    useSnapshot(["selected", "newTask", "taskListLoading"], (state) => {
      const task = selectedTask(state);

      return {
        task,
        projectRemoved: Boolean(
          task &&
          state.projectsLoaded &&
          !(state.chat?.task === task.id && state.chat.missing) &&
          !projectApproved(state.projects, task.repository),
        ),
      };
    });

  const { detailRef, headerRef, stacked } = useStackedLayout(task?.id);

  const newTaskViewRef = useArrivalMotion(
    detailRef,
    selected ?? undefined,
    Boolean(newTask),
  );

  const taskViewRef = useNewTaskMotion(detailRef, Boolean(newTask), task?.id);

  const loading = !task && Boolean(selected) && taskListLoading;
  // Hosts without a restored selection pick a task once the list loads.
  const awaitingSelection = !task && !loading && taskListLoading;

  if (newTask) {
    return (
      <section
        ref={detailRef}
        id="detail"
        className="detail has-task"
        aria-label="New task"
      >
        <NewTaskView newTask={newTask} viewRef={newTaskViewRef} />
      </section>
    );
  }

  return (
    <section
      ref={detailRef}
      id="detail"
      className={`detail${task || loading ? " has-task" : ""}`}
      aria-label="Selected task"
      data-task={task?.id}
      data-stacked={stacked || undefined}
      aria-busy={loading || undefined}
    >
      {task || loading ? (
        <div ref={taskViewRef} key={selected} className="task-view">
          <div ref={headerRef} className="task-header">
            <LoadingSwap
              className="task-header-loading-swap"
              loading={loading}
              busy={false}
              skeleton={<TaskHeaderSkeleton title={task?.title} />}
            >
              {task ? (
                <>
                  <div className="task-topline">
                    <TaskTitle task={task} />
                    <TaskMenu task={task} />
                  </div>
                  <ArchivedTaskNotice task={task} />
                  {projectRemoved && (
                    <Notice
                      tone="warning"
                      message="Add this project again before starting another turn. You can still view its task history."
                    />
                  )}
                </>
              ) : null}
            </LoadingSwap>
          </div>
          <EvidenceTabs task={task} taskId={selected ?? ""} />
        </div>
      ) : (
        !awaitingSelection && (
          <div className="empty">
            <Icon name="task-card" size={33} className="empty-icon" />
            <p>Task details will show here.</p>
          </div>
        )
      )}
      <TaskInspectorLoading loading={awaitingSelection} />
    </section>
  );
}

// Evidence needs room for its tabs and a few activity rows.
const MIN_EVIDENCE_HEIGHT = 280;

// When a fixed header would squeeze the evidence, the whole inspector scrolls instead.
function useStackedLayout(taskId?: string) {
  const detailRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);

  useLayoutEffect(() => {
    const detail = detailRef.current;
    const header = headerRef.current;

    if (!detail || !header || typeof ResizeObserver === "undefined") {
      return setStacked(false);
    }

    // Stacking leaves both heights unchanged, so this cannot oscillate.
    const measure = () =>
      setStacked(
        detail.clientHeight - header.offsetHeight < MIN_EVIDENCE_HEIGHT,
      );

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(detail);
    observer.observe(header);

    return () => observer.disconnect();
  }, [taskId]);

  return { detailRef, headerRef, stacked };
}
