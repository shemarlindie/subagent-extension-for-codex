import { isSettingsPageDialog } from "../../../../panel/app/navigation/pages.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import { NewTaskPage } from "../features/delegation/new-task-page.tsx";
import { TaskPage } from "../features/inspector/task-page.tsx";
import { ProjectsPage } from "../features/projects/projects-page.tsx";
import { WorkerNotices } from "../features/providers/worker-notices.tsx";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { TaskFilters } from "../features/tasks/task-filters.tsx";
import { TaskList } from "../features/tasks/task-list.tsx";
import { Box } from "../ui/elements.ts";
import { view } from "../ui/view.ts";
import { DialogPage } from "./dialog-page.tsx";
import { Header } from "./header.tsx";
import { Notices } from "./notices.tsx";

/** The task list, with its scope and filters. */
const TaskListPage = () => (
  <Box flexDirection="column">
    <Header />
    <WorkerNotices />
    <TaskFilters />
    <Box flexDirection="column" overflowY="scroll">
      <TaskList />
    </Box>
  </Box>
);

/** The page the panel's state asks for. A dialog takes its page's place. */
function CurrentPage() {
  const { state } = view();
  const { dialog, newTask, page } = state;
  const task = selectedTask(state);

  if (dialog && !isSettingsPageDialog(dialog)) {
    return <DialogPage dialog={dialog} />;
  }

  if (page === "projects") return <ProjectsPage />;
  if (page === "settings") return <SettingsPage />;
  if (newTask) return <NewTaskPage newTask={newTask} />;

  return task ? <TaskPage task={task} /> : <TaskListPage />;
}

/** The whole pane: one page at a time, in a single column. */
export const App = () => (
  <Box flexDirection="column">
    <Notices />
    <CurrentPage />
  </Box>
);
