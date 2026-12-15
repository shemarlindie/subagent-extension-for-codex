import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Loading } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { sectionGap, view } from "../../ui/view.ts";
import {
  ConversationSelect,
  FilterSelect,
  ProjectSelect,
  scopeSubtitle,
} from "./list-controls.tsx";
import { leaveListPage, openListPage } from "./list-view.ts";
import { MarkAllRead, TaskListBody, taskListRows } from "./task-list.tsx";

/** Finds tasks by title, across this conversation or every conversation. */
export function SearchPage() {
  const { controller, state, local } = view();
  const rows = state.taskListLoading ? undefined : taskListRows();

  return (
    <Page
      title="Search tasks"
      subtitle={scopeSubtitle()}
      backLabel="Tasks"
      onBack={() => {
        local.forget("search:task-search");
        controller.setSearch("");
        leaveListPage();
      }}
      actions={
        <Action
          id="search-select"
          label="Select"
          quiet
          disabled={!rows?.tasks.length}
          onPress={() => openListPage("select", "search")}
        />
      }
    >
      <Box flexDirection="column" gap={sectionGap()}>
        <SearchField
          id="task-search"
          placeholder="Search tasks"
          value={state.search}
          autoFocus
          onInput={(value) => controller.setSearch(value)}
        />
        <Box gap="xs" alignItems="center" flexWrap="wrap">
          <ConversationSelect />
          {!state.conversation && <ProjectSelect />}
          <FilterSelect />
        </Box>
        {rows ? (
          <>
            <MarkAllRead rows={rows} />
            <TaskListBody rows={rows} />
          </>
        ) : (
          <Loading label="Loading tasks…" />
        )}
      </Box>
    </Page>
  );
}
