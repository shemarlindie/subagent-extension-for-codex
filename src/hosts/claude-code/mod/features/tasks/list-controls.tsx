import type { Project } from "../../../../../panel/app/state/types.ts";
import {
  projectChoices,
  projectGroupName,
  projectScopeName,
} from "../../../../../panel/features/projects/selectors.ts";
import {
  effectiveFilter,
  emptyListText,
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

/** The pane names the attention filter after its Needs you section. */
const filterLabel = (filter: Filter) =>
  filter === "attention" ? "Needs you" : FILTER_LABELS[filter];

/** What the list says when no task matches its search and filter. */
export function emptyText(search: string, filter: Filter) {
  if (filter !== "attention") return emptyListText(search, filter);

  return search
    ? `No tasks match “${search}” in Needs you.`
    : "Nothing needs you.";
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
      key="Task filter"
      value={current}
      options={MENU_FILTERS.filter((filter) =>
        showFilter(filter, current, counts[filter]),
      ).map((filter) => ({
        value: filter,
        label:
          filter === "all"
            ? "All tasks"
            : `${filterLabel(filter)} · ${counts[filter]}`,
      }))}
      onSelect={(value) => {
        const filter = FILTERS.find((filter) => filter === value);
        if (filter) controller.setFilter(filter);
      }}
    />
  );
}

/**
 * The list's controller, with the list marked as open. A project's scope
 * otherwise opens a task by itself.
 */
function keepListOpen() {
  const { controller } = view();
  controller.selection.showList();

  return controller;
}

/** Lists one project's tasks, or every project's. */
export const openProject = (target?: Project) =>
  keepListOpen().changeProject(target?.repository, target?.project);

/** Lists every conversation's tasks. */
export const openAllConversations = () => keepListOpen().allChats();

/** Chooses one project or all, outside a conversation. */
export function ProjectSelect() {
  const { controller, state } = view();
  if (!state.projectsLoaded) return null;
  const choices = projectChoices(state);

  return (
    <Select
      key="Project"
      value={state.project ?? state.repository ?? ""}
      options={[
        { value: "", label: "All projects" },
        ...[...choices].map(([value, project]) => ({
          value,
          label: projectGroupName(value, project),
        })),
      ]}
      onSelect={(value) =>
        controller.run(() => openProject(choices.get(value)))
      }
    />
  );
}

/** Lists this conversation's tasks or every conversation's. */
export function ConversationSelect() {
  const { controller, state, showSession } = view();

  return (
    <Select
      key="Conversation"
      value={state.conversation ? "this" : "all"}
      options={[
        { value: "this", label: "This conversation" },
        { value: "all", label: "All conversations" },
      ]}
      onSelect={(value) => {
        if (value === "all") controller.run(openAllConversations);
        else if (!state.conversation) showSession();
      }}
    />
  );
}
