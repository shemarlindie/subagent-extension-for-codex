import {
  effectiveFilter,
  FILTER_LABELS,
  filterCounts,
  visibleTasks,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Filter } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { Tabs } from "../../ui/tabs.tsx";
import { view } from "../../ui/view.ts";

/** Shorter names for a narrow pane, where a filter's long one would wrap. */
const SHORT_LABELS: Partial<Record<Filter, string>> = {
  attention: "Attention",
};

const SEARCHING = "task-search:open";

/** The task list's status filters with their counts, and its search. */
export function TaskFilters() {
  const { controller, local, state } = view();
  const counts = filterCounts(state);
  const current = effectiveFilter(state);
  const searching = Boolean(state.search) || local.get(SEARCHING, false);

  const shown = (Object.keys(FILTER_LABELS) as Filter[]).filter(
    (filter) => filter === "all" || counts[filter] > 0 || filter === current,
  );

  const unread = visibleTasks(state).filter((task) => task.unread);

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
              label: SHORT_LABELS[filter] ?? FILTER_LABELS[filter],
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
      {current === "unread" && unread.length > 0 && (
        <Box justifyContent="flex-end">
          <Action
            id="mark-all-read"
            label="Mark all read"
            quiet
            onPress={() => controller.taskActions.unread.markAllRead(unread)}
          />
        </Box>
      )}
    </Box>
  );
}
