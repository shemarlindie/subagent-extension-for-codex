import { WorkerReadinessNotice } from "../features/providers/worker-readiness-notice.tsx";
import { TaskInspector } from "../features/tasks/inspector/task-inspector.tsx";
import { TaskFilters } from "../features/tasks/list/task-filters.tsx";
import { TaskList } from "../features/tasks/list/task-list.tsx";
import { Header } from "./header.tsx";
import { TaskLayout, useTaskRail } from "./task-layout.tsx";

export function TasksPage() {
  const rail = useTaskRail();

  return (
    <>
      <Header taskRail={rail} />
      <WorkerReadinessNotice />
      <TaskLayout
        rail={rail}
        list={
          <>
            <TaskFilters />
            <TaskList />
          </>
        }
        inspector={<TaskInspector />}
      />
    </>
  );
}
