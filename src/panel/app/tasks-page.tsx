import { Activity, useLayoutEffect } from "react";

import { PluginRenameNotice } from "../features/plugin-rename/plugin-rename-notice.tsx";
import { usePluginRename } from "../features/plugin-rename/use-plugin-rename.ts";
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
  const rename = usePluginRename();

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
      <Header
        taskRail={rail}
        upgradeGuide={rename.dismissed && !rename.duplicate}
      />
      <PluginRenameNotice
        dismissed={rename.dismissed}
        duplicate={rename.duplicate}
        onDismiss={rename.dismiss}
      />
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
