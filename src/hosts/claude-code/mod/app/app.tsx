import { isSettingsPageDialog } from "../../../../panel/app/navigation/pages.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import {
  AttachPage,
  type DraftFilesProps,
} from "../features/attachments/draft-files.tsx";
import {
  NewTaskPage,
  QuickStart,
} from "../features/delegation/new-task-page.tsx";
import { TaskPage } from "../features/inspector/task-page.tsx";
import { ProjectsPage } from "../features/projects/projects-page.tsx";
import { PlanUsagePage } from "../features/providers/plan-usage-meter.tsx";
import { WorkerNotices } from "../features/providers/worker-notices.tsx";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { listView, openListPage } from "../features/tasks/list-view.ts";
import { ManagePage } from "../features/tasks/manage-page.tsx";
import { PinnedPage } from "../features/tasks/pinned-page.tsx";
import { SearchPage } from "../features/tasks/search-page.tsx";
import { SelectPage } from "../features/tasks/select-page.tsx";
import { TaskList } from "../features/tasks/task-list.tsx";
import { Frame } from "../layout/frame.tsx";
import { Box } from "../ui/elements.ts";
import { view } from "../ui/view.ts";
import { DialogPage } from "./dialog-page.tsx";
import { Header } from "./header.tsx";

/** The task list under its scope and main actions, or one of its own pages. */
function TaskListPage() {
  const { page } = listView();

  if (page === "search") return <SearchPage />;
  if (page === "select") return <SelectPage />;
  if (page === "pins") return <PinnedPage />;
  if (page === "manage") return <ManagePage />;

  if (page === "usage") {
    return <PlanUsagePage onBack={() => openListPage("manage")} />;
  }

  return (
    <Frame header={<Header />} footer={<QuickStart />}>
      <Box flexDirection="column" gap="sm">
        <WorkerNotices />
        <TaskList />
      </Box>
    </Frame>
  );
}

/** The pane: the page the panel's state asks for. A dialog takes its page's place. */
export function App() {
  const { state } = view();
  const { dialog, newTask, page } = state;
  const task = selectedTask(state);
  const draft = view().local.get<DraftFilesProps>("preview:draft");
  if (draft) return <AttachPage draft={draft} />;

  if (dialog && !isSettingsPageDialog(dialog)) {
    return <DialogPage dialog={dialog} />;
  }

  if (page === "projects") return <ProjectsPage />;
  if (page === "settings") return <SettingsPage />;
  if (newTask) return <NewTaskPage newTask={newTask} />;

  return task && !state.browsing ? <TaskPage task={task} /> : <TaskListPage />;
}
