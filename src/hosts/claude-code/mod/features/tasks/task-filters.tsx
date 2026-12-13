import {
  effectiveFilter,
  FILTER_LABELS,
  filterCounts,
  FILTERS,
  showFilter,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { Tabs } from "../../ui/tabs.tsx";
import { view } from "../../ui/view.ts";

const SEARCHING = "task-search:open";

/** The task list's status filters with their counts, and its search. */
export function TaskFilters({ tasks }: { tasks?: Task[] }) {
  const { controller, local, state } = view();
  const counts = filterCounts(state);
  const current = effectiveFilter(state);
  const searching = Boolean(state.search) || local.get(SEARCHING, false);

  const shown = FILTERS.filter((filter) =>
    showFilter(filter, current, counts[filter]),
  );

  return (
    <Box flexDirection="column" gap="xs">
      {searching && (
        <Box columnGap="xs" alignItems="center" justifyContent="space-between">
          <Field
            id="task-search"
            placeholder="Search tasks"
            value={state.search}
            autoFocus
            onInput={(value) => controller.setSearch(value)}
          />
          <IconAction
            id="clear-search"
            icon="close"
            iconSize={9}
            label="Close search"
            onPress={() => {
              controller.setSearch("");
              local.set(SEARCHING, false);
            }}
          />
        </Box>
      )}
      <Box columnGap="xs" alignItems="flex-start">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Tabs
            id="filter"
            tabs={shown.map((filter) => ({
              id: filter,
              label:
                filter === "attention" ? "Attention" : FILTER_LABELS[filter],
              detail: String(counts[filter]),
            }))}
            current={current}
            onSelect={(filter) => controller.setFilter(filter)}
          />
        </Box>
        {!searching && (
          <Box flexShrink={0}>
            <IconAction
              id="open-search"
              icon="search"
              label="Search tasks"
              onPress={() => local.set(SEARCHING, true)}
            />
          </Box>
        )}
      </Box>
      {tasks && current === "unread" && counts.unread > 0 && (
        <Box justifyContent="flex-end">
          <Action
            id="mark-all-read"
            label="Mark all read"
            quiet
            onPress={() => controller.taskActions.unread.markAllRead(tasks)}
          />
        </Box>
      )}
    </Box>
  );
}
