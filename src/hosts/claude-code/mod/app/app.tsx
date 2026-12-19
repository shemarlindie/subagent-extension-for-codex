import { isSettingsPageDialog } from "../../../../panel/app/navigation/pages.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import { TaskPage } from "../features/inspector/task-page.tsx";
import {
  PlanMeter,
  PlanUsagePage,
} from "../features/providers/plan-usage-meter.tsx";
import { WorkerNotices } from "../features/providers/worker-notices.tsx";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { ArchivedPage } from "../features/tasks/archived-page.tsx";
import {
  leaveListPage,
  listView,
  openListPage,
} from "../features/tasks/list-view.ts";
import { ManagePage } from "../features/tasks/manage-page.tsx";
import { SearchPage } from "../features/tasks/search-page.tsx";
import { Pages, TaskList, taskListRows } from "../features/tasks/task-list.tsx";
import { Frame } from "../layout/frame.tsx";
import { Box } from "../ui/elements.ts";
import { view } from "../ui/view.ts";
import { DialogPage } from "./dialog-page.tsx";
import { Header } from "./header.tsx";

/** The task list under its scope and main actions, or one of its own pages. */
function TaskListPage() {
  const { page } = listView();

  if (page === "search") return <SearchPage />;
  if (page === "manage") return <ManagePage />;
  if (page === "archived") return <ArchivedPage />;
  if (page === "usage") return <PlanUsagePage onBack={leaveListPage} />;

  const rows = taskListRows();

  return (
    <Frame
      header={<Header />}
      footer={
        <Box flexDirection="column" gap="md">
          <Pages rows={rows} />
          <PlanMeter onOpen={() => openListPage("usage")} />
        </Box>
      }
    >
      <Box flexDirection="column" gap="sm">
        <WorkerNotices />
        <TaskList rows={rows} />
      </Box>
    </Frame>
  );
}

/** The pane: the page the panel's state asks for. A dialog takes its page's place. */
export function App() {
  const { state } = view();
  const { dialog, page } = state;
  const task = selectedTask(state);

  if (dialog && !isSettingsPageDialog(dialog)) {
    return <DialogPage dialog={dialog} />;
  }

  if (page === "settings") return <SettingsPage />;

  return task && !state.browsing ? <TaskPage task={task} /> : <TaskListPage />;
}
