import {
  effectiveFilter,
  FILTER_LABELS,
  filterCounts,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Filter } from "../../../../../panel/features/tasks/types.ts";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { view } from "../../ui/view.ts";

/** The task list's search and status filters, with each filter's count. */
export function TaskFilters() {
  const { controller, state } = view();
  const counts = filterCounts(state);
  const current = effectiveFilter(state);

  const shown = (Object.keys(FILTER_LABELS) as Filter[]).filter(
    (filter) => filter === "all" || counts[filter] > 0 || filter === current,
  );

  return (
    <Box flexDirection="column">
      <Field
        id="task-search"
        label="Search tasks"
        placeholder="Search tasks"
        value={state.search}
        onInput={(value) => controller.setSearch(value)}
      />
      <Box columnGap={2} flexWrap="wrap">
        {shown.map((filter) => (
          <Button
            key={`filter-${filter}`}
            label={FILTER_LABELS[filter]}
            plain
            onPress={() => controller.setFilter(filter)}
          >
            <Text
              bold={filter === current}
              underline={filter === current}
              dimColor={filter !== current}
            >
              {FILTER_LABELS[filter]} {counts[filter]}
            </Text>
          </Button>
        ))}
      </Box>
    </Box>
  );
}
