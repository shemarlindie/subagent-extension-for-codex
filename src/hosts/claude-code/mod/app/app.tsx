import { isSettingsPageDialog } from "../../../../panel/app/navigation/pages.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import { NewTaskPage } from "../features/delegation/new-task-page.tsx";
import { TaskPage } from "../features/inspector/task-page.tsx";
import { ProjectsPage } from "../features/projects/projects-page.tsx";
import { WorkerNotices } from "../features/providers/worker-notices.tsx";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { TaskList } from "../features/tasks/task-list.tsx";
import { Frame } from "../layout/frame.tsx";
import { Box } from "../ui/elements.ts";
import { view } from "../ui/view.ts";
import { DialogPage } from "./dialog-page.tsx";
import { Header } from "./header.tsx";

/** The task list, under its scope and main actions. */
const TaskListPage = () => (
  <Frame header={<Header />} headerRows={2}>
    <Box flexDirection="column" gap="sm">
      <WorkerNotices />
      <TaskList />
    </Box>
  </Frame>
);

/** The pane: the page the panel's state asks for. A dialog takes its page's place. */
export function App() {
  const { state } = view();
  const { dialog, newTask, page } = state;
  const task = selectedTask(state);

  if (dialog && !isSettingsPageDialog(dialog)) {
    return <DialogPage dialog={dialog} />;
  }

  if (page === "projects") return <ProjectsPage />;
  if (page === "settings") return <SettingsPage />;
  if (newTask) return <NewTaskPage newTask={newTask} />;

  return task && !state.browsing ? <TaskPage task={task} /> : <TaskListPage />;
}
