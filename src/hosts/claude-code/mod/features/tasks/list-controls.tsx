import {
  projectChoices,
  projectGroupName,
  projectScopeName,
} from "../../../../../panel/features/projects/selectors.ts";
import {
  effectiveFilter,
  FILTER_LABELS,
  filterCounts,
  FILTERS,
  showFilter,
} from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Filter } from "../../../../../panel/features/tasks/types.ts";
import { Select } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";

/** What the list covers, such as "web-app · This conversation". */
export function scopeSubtitle() {
  const { conversation, project, repository, projects } = view().state;
  const key = project ?? repository;

  return [
    key && projectScopeName(key, projects),
    conversation ? "This conversation" : "All conversations",
  ]
    .filter(Boolean)
    .join(" · ");
}

// All leads the menu. The rest keep the panel's order.
const MENU_FILTERS: Filter[] = [
  "all",
  ...FILTERS.filter((filter) => filter !== "all"),
];

/** The status filter, with a count beside each filter that holds tasks. */
export function FilterSelect() {
  const { controller, state } = view();
  const counts = filterCounts(state);
  const current = effectiveFilter(state);

  return (
    <Select
      key="task-filter"
      value={current}
      options={MENU_FILTERS.filter((filter) =>
        showFilter(filter, current, counts[filter]),
      ).map((filter) => ({
        value: filter,
        label:
          filter === "all"
            ? "All tasks"
            : `${FILTER_LABELS[filter]} · ${counts[filter]}`,
      }))}
      onSelect={(value) => {
        const filter = FILTERS.find((filter) => filter === value);
        if (filter) controller.setFilter(filter);
      }}
    />
  );
}

/** Chooses one project or all, outside a conversation. */
export function ProjectSelect() {
  const { controller, state } = view();
  if (!state.projectsLoaded) return null;
  const choices = projectChoices(state);

  return (
    <Select
      key="project-scope"
      value={state.project ?? state.repository ?? ""}
      options={[
        { value: "", label: "All projects" },
        ...[...choices].map(([value, project]) => ({
          value,
          label: projectGroupName(value, project),
        })),
      ]}
      onSelect={(value) => {
        const target = choices.get(value);

        controller.run(() =>
          controller.changeProject(target?.repository, target?.project),
        );
      }}
    />
  );
}

/** Lists this conversation's tasks or every conversation's. */
export function ConversationSelect() {
  const { controller, state, showSession } = view();

  return (
    <Select
      key="conversation-scope"
      value={state.conversation ? "this" : "all"}
      options={[
        { value: "this", label: "This conversation" },
        { value: "all", label: "All conversations" },
      ]}
      onSelect={(value) => {
        if (value === "all") controller.run(() => controller.allChats());
        else if (!state.conversation) showSession();
      }}
    />
  );
}
