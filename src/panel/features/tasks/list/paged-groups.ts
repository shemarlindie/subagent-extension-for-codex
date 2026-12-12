import { MISSING_CHECKOUTS } from "../../../../core/shared/projects/project-key.ts";
import { READ_COMPLETED_PAGE_SIZE } from "../../../../core/shared/tasks/read-completed-pages.ts";
import { GROUP_ROW_LIMIT, groupRows, type ProjectTasks } from "./selectors.ts";

export const COLLAPSED_PROJECTS_KEY = "dw_collapsed_projects";

type GroupState = {
  overrides: ReadonlySet<string>;
  limit: (project: string) => number | undefined;
  setLimit: (project: string, limit?: number) => void;
  unloaded: (project: string) => number;
  loadMore: (project: string) => void;
};

/** The visible rows and paging actions for each project in the all-projects list. */
export function pagedGroups(
  groups: ProjectTasks[],
  search: string,
  current: string | undefined,
  state: GroupState,
) {
  const capped = !search && groups.length > 1;

  return groups.map(({ project, tasks }) => {
    const limit = state.limit(project) ?? GROUP_ROW_LIMIT;

    const rows = capped
      ? groupRows(tasks, current, limit)
      : { shown: tasks, hidden: [] };

    const unloaded = state.unloaded(project);

    return {
      project,
      tasks,
      ...rows,
      unloaded,
      open: state.overrides.has(project) === (project === MISSING_CHECKOUTS),
      canShowLess:
        capped &&
        limit > GROUP_ROW_LIMIT &&
        groupRows(tasks, current).hidden.length > 0,
      showMore: () => {
        state.setLimit(project, limit + READ_COMPLETED_PAGE_SIZE);

        // Read another page only when the rows on hand can't fill it.
        if (unloaded && rows.hidden.length < READ_COMPLETED_PAGE_SIZE) {
          state.loadMore(project);
        }
      },
      showLess: () => state.setLimit(project),
    };
  });
}
