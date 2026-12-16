import { Activity, useLayoutEffect } from "react";

import { DuplicatePluginNotice } from "../features/duplicate-plugin/duplicate-plugin-notice.tsx";
import { WorkerReadinessNotice } from "../features/providers/worker-readiness-notice.tsx";
import { TaskInspector } from "../features/tasks/inspector/task-inspector.tsx";
import { TaskFilters } from "../features/tasks/list/task-filters.tsx";
import { TaskList } from "../features/tasks/list/task-list.tsx";
import { Header } from "./header.tsx";
import { useController, useSnapshot } from "./state/controller-context.tsx";
import { TaskLayout, useTaskRail } from "./task-layout.tsx";

export function TasksPage() {
  const rail = useTaskRail();
  const controller = useController();

  const hiddenTask = useSnapshot((state) =>
    state.browsing ? state.selected : undefined,
  );

  useLayoutEffect(() => {
    if (!rail.narrow && hiddenTask) {
      controller.run(() => controller.selection.select(hiddenTask));
    }
  }, [controller, hiddenTask, rail.narrow]);

  return (
    <>
      <Header taskRail={rail} />
      <DuplicatePluginNotice />
      <WorkerReadinessNotice />
      <TaskLayout
        rail={rail}
        list={
          <>
            <TaskFilters />
            <TaskList />
          </>
        }
        inspector={
          // Pause effects such as marking Chat read while the list covers the task.
          <Activity mode={hiddenTask ? "hidden" : "visible"}>
            <TaskInspector />
          </Activity>
        }
      />
    </>
  );
}
